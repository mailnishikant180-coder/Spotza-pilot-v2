import { Badge } from '@/src/components';
import type { DbComplaintStatus, DbListingStatus } from '@/src/types/database';

const LISTING_STATUS_META: Record<
  DbListingStatus,
  {
    label: string;
    variant: 'default' | 'success' | 'warning' | 'error' | 'info';
  }
> = {
  draft: { label: 'Draft', variant: 'default' },
  pending_approval: { label: 'Pending Admin Approval', variant: 'warning' },
  active: { label: 'Approved · Live', variant: 'success' },
  rejected: { label: 'Rejected', variant: 'error' },
  paused: { label: 'Paused', variant: 'info' },
  unavailable: { label: 'Unavailable', variant: 'error' },
};

export function getListingStatusLabel(status: DbListingStatus): string {
  return LISTING_STATUS_META[status]?.label ?? status;
}

export function FacilityStatusBadge({ status }: { status: DbListingStatus }) {
  const meta = LISTING_STATUS_META[status] ?? {
    label: status,
    variant: 'default' as const,
  };
  return (
    <Badge variant={meta.variant} showIcon={false}>
      {meta.label}
    </Badge>
  );
}

const COMPLAINT_STATUS_META: Record<
  DbComplaintStatus,
  {
    label: string;
    variant: 'default' | 'success' | 'warning' | 'error' | 'info';
  }
> = {
  submitted: { label: 'Submitted', variant: 'warning' },
  under_review: { label: 'Under Admin Review', variant: 'info' },
  response_submitted: { label: 'Response Submitted', variant: 'info' },
  escalated: { label: 'Escalated to Admin', variant: 'error' },
  resolved: { label: 'Resolved (Admin)', variant: 'success' },
  rejected: { label: 'Rejected (Admin)', variant: 'default' },
  closed: { label: 'Closed', variant: 'default' },
};

export function ComplaintStatusBadge({ status }: { status: DbComplaintStatus }) {
  const meta = COMPLAINT_STATUS_META[status] ?? {
    label: status,
    variant: 'default' as const,
  };
  return (
    <Badge variant={meta.variant} showIcon={false}>
      {meta.label}
    </Badge>
  );
}
