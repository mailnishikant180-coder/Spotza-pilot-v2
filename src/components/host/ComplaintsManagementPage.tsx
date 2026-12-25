import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  FileText,
  MessageSquare,
  Paperclip,
  RefreshCw,
  Send,
  ShieldCheck,
} from 'lucide-react';
import { useAuth } from '@/src/app/AuthContext';
import {
  Alert,
  Badge,
  Button,
  Card,
  Container,
  EmptyState,
  Select,
} from '@/src/components';
import {
  getAuthorizedFacilityPortfolio,
  listAuthorizedFacilityComplaints,
  submitHostComplaintResponse,
  type AuthorizedFacilityBundle,
  type FacilityComplaintThread,
} from '@/src/services';
import type {
  DbComplaintStatus,
  DbFacilityPermission,
} from '@/src/types/database';
import { cn } from '@/src/utils/cn';
import { ComplaintStatusBadge } from './FacilityStatusBadge';
import { useOperatorFacilityContext } from './OperatorFacilityContext';

const STATUS_FILTER_OPTIONS = [
  { value: 'all', label: 'All Statuses' },
  { value: 'submitted', label: 'Submitted' },
  { value: 'under_review', label: 'Under Admin Review' },
  { value: 'response_submitted', label: 'Response Submitted' },
  { value: 'escalated', label: 'Escalated' },
  { value: 'resolved', label: 'Resolved' },
  { value: 'closed', label: 'Closed' },
];

function hasPermission(
  bundle: AuthorizedFacilityBundle | undefined,
  perm: DbFacilityPermission
): boolean {
  if (!bundle) return false;
  if (bundle.effectivePermissions === 'full_owner') return true;
  return bundle.effectivePermissions.includes(perm);
}

export interface ComplaintsManagementPageProps {
  roleScope: 'individual_owner' | 'operator';
}

export function ComplaintsManagementPage({
  roleScope,
}: ComplaintsManagementPageProps) {
  const { authUser, isLiveBackend } = useAuth();
  const operatorCtx = useOperatorFacilityContext();

  const [ownerFacilities, setOwnerFacilities] = useState<
    readonly AuthorizedFacilityBundle[]
  >([]);
  const [facilityFilter, setFacilityFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [threads, setThreads] = useState<readonly FacilityComplaintThread[]>([]);
  const [selectedComplaintId, setSelectedComplaintId] = useState<string | null>(
    null
  );
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    variant: 'success' | 'error';
    message: string;
  } | null>(null);

  const [responseText, setResponseText] = useState('');
  const [nextStatus, setNextStatus] = useState<'response_submitted' | 'escalated'>(
    'response_submitted'
  );
  const [attachmentFiles, setAttachmentFiles] = useState<File[]>([]);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const facilities =
    roleScope === 'operator' && operatorCtx
      ? operatorCtx.facilities
      : ownerFacilities;

  useEffect(() => {
    if (roleScope === 'operator' && operatorCtx?.selectedFacilityId) {
      setFacilityFilter(operatorCtx.selectedFacilityId);
    }
  }, [operatorCtx?.selectedFacilityId, roleScope]);

  const loadPortfolioAndComplaints = useCallback(async () => {
    if (!isLiveBackend || !authUser) {
      setThreads([]);
      return;
    }

    setIsLoading(true);
    setErrorMessage(null);

    let activePortfolio = facilities;
    if (roleScope === 'individual_owner') {
      const pfRes = await getAuthorizedFacilityPortfolio({
        userId: authUser.id,
        scope: 'individual_owner',
      });
      if (!pfRes.ok) {
        setIsLoading(false);
        setErrorMessage(pfRes.error.message);
        return;
      }
      activePortfolio = pfRes.data;
      setOwnerFacilities(pfRes.data);
    }

    const complaintEligibleIds = activePortfolio
      .filter(
        (b) =>
          b.effectivePermissions === 'full_owner' ||
          b.effectivePermissions.includes('view_complaints') ||
          b.effectivePermissions.includes('respond_complaints')
      )
      .map((b) => b.listing.id);

    if (complaintEligibleIds.length === 0) {
      setIsLoading(false);
      setThreads([]);
      return;
    }

    const compRes = await listAuthorizedFacilityComplaints(complaintEligibleIds);
    setIsLoading(false);

    if (!compRes.ok) {
      setErrorMessage(compRes.error.message);
      setThreads([]);
      return;
    }

    setThreads(compRes.data);
    setSelectedComplaintId((prev) =>
      prev && compRes.data.some((t) => t.complaint.id === prev)
        ? prev
        : compRes.data[0]?.complaint.id ?? null
    );
  }, [authUser, facilities, isLiveBackend, roleScope]);

  useEffect(() => {
    void loadPortfolioAndComplaints();
  }, [loadPortfolioAndComplaints]);

  const facilityById = useMemo(() => {
    const map = new Map<string, AuthorizedFacilityBundle>();
    for (const f of facilities) {
      map.set(f.listing.id, f);
    }
    return map;
  }, [facilities]);

  const filteredThreads = useMemo(() => {
    return threads.filter((t) => {
      if (facilityFilter !== 'all' && t.complaint.listing_id !== facilityFilter) {
        return false;
      }
      if (
        statusFilter !== 'all' &&
        t.complaint.status !== (statusFilter as DbComplaintStatus)
      ) {
        return false;
      }
      return true;
    });
  }, [facilityFilter, statusFilter, threads]);

  const activeThread = useMemo(
    () =>
      filteredThreads.find((t) => t.complaint.id === selectedComplaintId) ??
      filteredThreads[0] ??
      null,
    [filteredThreads, selectedComplaintId]
  );

  // Clear stale draft message when switching complaints
  useEffect(() => {
    setResponseText('');
    setAttachmentFiles([]);
    setFeedback(null);
  }, [activeThread?.complaint.id]);

  const activeFacilityBundle = activeThread
    ? facilityById.get(activeThread.complaint.listing_id)
    : undefined;

  const canRespondToSelected = hasPermission(
    activeFacilityBundle,
    'respond_complaints'
  );
  const isSelectedLocked = Boolean(
    activeThread &&
      (activeThread.complaint.status === 'resolved' ||
        activeThread.complaint.status === 'rejected' ||
        activeThread.complaint.status === 'closed')
  );

  const handleSubmitResponse = async (e: FormEvent) => {
    e.preventDefault();
    if (!authUser || !activeThread) return;
    setFeedback(null);

    const responderRole =
      roleScope === 'individual_owner'
        ? 'owner'
        : activeFacilityBundle?.effectivePermissions === 'full_owner'
          ? 'operator'
          : 'staff';

    setIsSubmitting(true);
    const res = await submitHostComplaintResponse({
      complaint: activeThread.complaint,
      responderUserId: authUser.id,
      responderRole,
      message: responseText,
      nextStatus,
      attachmentFiles,
    });
    setIsSubmitting(false);

    if (!res.ok) {
      setFeedback({ variant: 'error', message: res.error.message });
      return;
    }

    setResponseText('');
    setAttachmentFiles([]);
    setFeedback({
      variant: 'success',
      message:
        nextStatus === 'escalated'
          ? 'Response recorded and dispute escalated to Platform Admin review.'
          : 'Official host response submitted.',
    });
    setThreads((prev) =>
      prev.map((item) =>
        item.complaint.id === res.data.complaint.id ? res.data : item
      )
    );
  };

  if (!isLiveBackend) {
    return (
      <Container maxWidth="xl" className="space-y-6 py-6 sm:py-8">
        <Alert variant="info" title="Supabase Connection Required for Live Complaints">
          Connect authenticated Supabase credentials to inspect facility
          complaints, upload response evidence, and track Admin dispute
          resolutions.
        </Alert>
      </Container>
    );
  }

  return (
    <Container maxWidth="xl" className="space-y-6 py-6 sm:py-8">
      <header className="flex flex-wrap items-end justify-between gap-4 border-b border-[var(--spotza-border-subtle)] pb-5">
        <div className="space-y-1">
          <Badge variant="success" showIcon={false}>
            {roleScope === 'operator'
              ? 'Operator · Complaints & Disputes'
              : 'Owner · Complaints & Disputes'}
          </Badge>
          <h1 className="text-2xl font-extrabold tracking-tight text-[var(--spotza-deep-forest)] sm:text-3xl">
            Complaints &amp; Dispute Responses
          </h1>
          <p className="text-xs text-[var(--spotza-text-secondary)] sm:text-sm">
            Review driver complaints scoped to your facilities, attach supporting
            evidence, and escalate cases when needed.
          </p>
        </div>

        <Button
          variant="outline"
          size="sm"
          leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
          onClick={() => void loadPortfolioAndComplaints()}
          isLoading={isLoading}
        >
          Refresh Queue
        </Button>
      </header>

      <Alert variant="info" title="Platform Admin Resolution Authority">
        Owners, operators, and authorized staff may submit responses, evidence, or
        escalate disputes. Final resolution, refund authorization, and case
        closure remain restricted to Platform Administrators.
      </Alert>

      {errorMessage && (
        <Alert variant="error" title="Unable to Load Complaints">
          {errorMessage}
        </Alert>
      )}

      <Card padding="md">
        <div className="grid gap-3 sm:grid-cols-2">
          <Select
            label="Filter by Facility"
            value={facilityFilter}
            onChange={(e) => setFacilityFilter(e.target.value)}
            options={[
              { value: 'all', label: 'All Authorized Facilities' },
              ...facilities.map((b) => ({
                value: b.listing.id,
                label: b.listing.title,
              })),
            ]}
          />
          <Select
            label="Filter by Status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            options={STATUS_FILTER_OPTIONS}
          />
        </div>
      </Card>

      {filteredThreads.length === 0 ? (
        <EmptyState
          title="No complaints or disputes in this view"
          description="Facility complaints linked to your authorized parking locations will appear here once submitted."
        />
      ) : (
        <div className="grid gap-6 lg:grid-cols-12">
          <div className="space-y-3 lg:col-span-5">
            {filteredThreads.map((thread) => {
              const facility = facilityById.get(thread.complaint.listing_id);
              const isSelected = activeThread?.complaint.id === thread.complaint.id;
              return (
                <button
                  key={thread.complaint.id}
                  type="button"
                  onClick={() => setSelectedComplaintId(thread.complaint.id)}
                  className={cn(
                    'w-full rounded-2xl border p-4 text-left transition-colors',
                    isSelected
                      ? 'border-[var(--spotza-emerald)] bg-[var(--spotza-mint)]/35'
                      : 'border-[var(--spotza-border-subtle)] bg-[var(--spotza-white)] hover:border-[var(--spotza-emerald)]/60'
                  )}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono text-xs font-bold text-[var(--spotza-deep-forest)]">
                      {thread.complaint.complaint_reference}
                    </span>
                    <ComplaintStatusBadge status={thread.complaint.status} />
                  </div>
                  <p className="mt-1.5 text-sm font-bold text-[var(--spotza-deep-forest)]">
                    {thread.complaint.subject}
                  </p>
                  <p className="mt-0.5 text-xs text-[var(--spotza-text-secondary)]">
                    {facility?.listing.title ?? 'Authorized Facility'} ·{' '}
                    {thread.complaint.category.replace('_', ' ')}
                  </p>
                  <p className="mt-1 text-[11px] text-[var(--spotza-text-secondary)]">
                    Opened {new Date(thread.complaint.created_at).toLocaleString()}
                  </p>
                </button>
              );
            })}
          </div>

          <div className="lg:col-span-7">
            {activeThread && (
              <Card
                header={
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <MessageSquare className="h-4 w-4 text-[var(--spotza-emerald)]" />
                        <span className="font-mono text-xs font-bold text-[var(--spotza-deep-forest)]">
                          {activeThread.complaint.complaint_reference}
                        </span>
                      </div>
                      <h2 className="mt-1 text-base font-bold text-[var(--spotza-deep-forest)]">
                        {activeThread.complaint.subject}
                      </h2>
                    </div>
                    <ComplaintStatusBadge status={activeThread.complaint.status} />
                  </div>
                }
              >
                <div className="space-y-5">
                  {feedback && (
                    <Alert
                      variant={feedback.variant}
                      title={
                        feedback.variant === 'success'
                          ? 'Response Recorded'
                          : 'Action Blocked'
                      }
                    >
                      {feedback.message}
                    </Alert>
                  )}

                  <div className="rounded-xl border border-[var(--spotza-border-subtle)] bg-[var(--spotza-warm-white)] p-3.5 text-xs space-y-1.5">
                    <p className="font-bold text-[var(--spotza-deep-forest)]">
                      Initial Report ({activeThread.complaint.submitted_by_role})
                    </p>
                    <p className="text-[var(--spotza-text-primary)]">
                      {activeThread.complaint.description}
                    </p>
                    {activeThread.complaint.booking_id && (
                      <p className="font-mono text-[11px] text-[var(--spotza-text-secondary)]">
                        Booking ID: {activeThread.complaint.booking_id}
                      </p>
                    )}
                    {activeThread.complaint.evidence_paths.length > 0 && (
                      <p className="text-[11px] text-[var(--spotza-secondary-green)]">
                        Evidence attached:{' '}
                        {activeThread.complaint.evidence_paths.length} file(s)
                      </p>
                    )}
                  </div>

                  {activeThread.complaint.resolution_notes && (
                    <div className="rounded-xl border border-[var(--spotza-emerald)]/35 bg-[var(--spotza-mint)]/35 p-3.5 text-xs">
                      <p className="inline-flex items-center gap-1.5 font-bold text-[var(--spotza-deep-forest)]">
                        <ShieldCheck className="h-4 w-4 text-[var(--spotza-emerald)]" />
                        Official Admin Resolution Decision
                      </p>
                      <p className="mt-1 text-[var(--spotza-text-primary)]">
                        {activeThread.complaint.resolution_notes}
                      </p>
                    </div>
                  )}

                  <div className="space-y-2.5">
                    <p className="text-xs font-bold text-[var(--spotza-deep-forest)]">
                      Response Audit Log ({activeThread.responses.length})
                    </p>
                    {activeThread.responses.length === 0 ? (
                      <p className="text-xs text-[var(--spotza-text-secondary)]">
                        No responses recorded yet.
                      </p>
                    ) : (
                      activeThread.responses.map((resp) => (
                        <div
                          key={resp.id}
                          className="rounded-xl border border-[var(--spotza-border-subtle)] bg-[var(--spotza-white)] p-3 text-xs space-y-1"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-bold capitalize text-[var(--spotza-deep-forest)]">
                              {resp.responder_role}
                            </span>
                            <span className="text-[11px] text-[var(--spotza-text-secondary)]">
                              {new Date(resp.created_at).toLocaleString()}
                            </span>
                          </div>
                          <p className="text-[var(--spotza-text-primary)]">
                            {resp.message}
                          </p>
                          {resp.attachment_paths.length > 0 && (
                            <p className="inline-flex items-center gap-1 text-[11px] text-[var(--spotza-secondary-green)]">
                              <FileText className="h-3.5 w-3.5" />
                              {resp.attachment_paths.length} evidence file(s) attached
                            </p>
                          )}
                        </div>
                      ))
                    )}
                  </div>

                  {isSelectedLocked ? (
                    <Alert variant="info" title="Case Locked">
                      This complaint has been {activeThread.complaint.status} by
                      an administrator and cannot accept new responses.
                    </Alert>
                  ) : !canRespondToSelected ? (
                    <Alert variant="warning" title="View-Only Complaints Permission">
                      Your facility staff permissions allow reading complaints but
                      do not grant respond_complaints access.
                    </Alert>
                  ) : (
                    <form
                      onSubmit={(e) => void handleSubmitResponse(e)}
                      className="space-y-3 border-t border-[var(--spotza-border-subtle)] pt-4"
                    >
                      <label
                        htmlFor="complaint-response-textarea"
                        className="block text-xs font-bold text-[var(--spotza-deep-forest)]"
                      >
                        Add Official Host Response *
                      </label>
                      <textarea
                        id="complaint-response-textarea"
                        rows={3}
                        required
                        value={responseText}
                        onChange={(e) => setResponseText(e.target.value)}
                        placeholder="Provide factual check-in logs, gate verification context, or inspection details..."
                        className="w-full rounded-xl border border-[var(--spotza-border-subtle)] bg-[var(--spotza-white)] px-3 py-2 text-xs text-[var(--spotza-text-primary)] focus:border-[var(--spotza-emerald)] focus:outline-none"
                      />

                      <div className="grid gap-3 sm:grid-cols-2">
                        <Select
                          label="Status Action"
                          value={nextStatus}
                          onChange={(e) =>
                            setNextStatus(
                              e.target.value as 'response_submitted' | 'escalated'
                            )
                          }
                          options={[
                            {
                              value: 'response_submitted',
                              label: 'Submit Response (response_submitted)',
                            },
                            {
                              value: 'escalated',
                              label: 'Escalate to Platform Admin (escalated)',
                            },
                          ]}
                        />

                        <div className="flex flex-col justify-end">
                          <label className="inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-[var(--spotza-border-subtle)] bg-[var(--spotza-warm-white)] px-3 py-2.5 text-xs font-semibold text-[var(--spotza-deep-forest)] hover:border-[var(--spotza-emerald)]">
                            <Paperclip className="h-3.5 w-3.5" />
                            {attachmentFiles.length > 0
                              ? `${attachmentFiles.length} file(s) ready`
                              : 'Attach Evidence (PDF/Image)'}
                            <input
                              type="file"
                              accept="application/pdf,image/jpeg,image/png,image/webp"
                              multiple
                              className="sr-only"
                              onChange={(e) =>
                                setAttachmentFiles(
                                  Array.from(e.target.files ?? [])
                                )
                              }
                            />
                          </label>
                        </div>
                      </div>

                      <Button
                        type="submit"
                        variant="primary"
                        size="sm"
                        leftIcon={<Send className="h-3.5 w-3.5" />}
                        isLoading={isSubmitting}
                      >
                        {nextStatus === 'escalated'
                          ? 'Submit & Escalate Case'
                          : 'Submit Response'}
                      </Button>
                    </form>
                  )}
                </div>
              </Card>
            )}
          </div>
        </div>
      )}
    </Container>
  );
}
