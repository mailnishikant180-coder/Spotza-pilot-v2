import type {
  DbComplaintActorRole,
  DbComplaintStatus,
  FacilityComplaintResponseRow,
  FacilityComplaintRow,
} from '@/src/types/database';
import { uploadToBucket } from '../storage/storageService';
import {
  createValidationError,
  failResult,
  mapSupabaseError,
  okResult,
  resolveConfiguredClient,
  type ServiceResult,
} from '../supabase/serviceUtils';

export interface FacilityComplaintThread {
  complaint: FacilityComplaintRow;
  responses: readonly FacilityComplaintResponseRow[];
}

export const HOST_ALLOWED_COMPLAINT_NEXT_STATUSES = new Set<DbComplaintStatus>([
  'response_submitted',
  'escalated',
]);

export function canHostTransitionComplaintStatus(
  currentStatus: DbComplaintStatus,
  nextStatus: DbComplaintStatus
): ServiceResult<true> {
  if (
    currentStatus === 'resolved' ||
    currentStatus === 'rejected' ||
    currentStatus === 'closed'
  ) {
    return failResult(
      'PERMISSION_DENIED',
      'Resolved or closed complaints cannot be altered by owners, operators, or staff.',
      'supabase',
      'COMPLAINT_LOCKED'
    );
  }

  if (!HOST_ALLOWED_COMPLAINT_STATUS_UPDATES.has(nextStatus)) {
    return failResult(
      'PERMISSION_DENIED',
      'Only platform administrators may resolve, reject, or close a complaint.',
      'supabase',
      'FORBIDDEN_ADMIN_RESOLUTION_ONLY'
    );
  }

  return okResult(true);
}

const HOST_ALLOWED_COMPLAINT_STATUS_UPDATES = HOST_ALLOWED_COMPLAINT_NEXT_STATUSES;

export async function listAuthorizedFacilityComplaints(
  listingIds: readonly string[]
): Promise<ServiceResult<readonly FacilityComplaintThread[]>> {
  if (listingIds.length === 0) {
    return okResult([]);
  }

  const resolved = resolveConfiguredClient<readonly FacilityComplaintThread[]>();
  if (!resolved.ready) return resolved.failure;

  const { data: complaints, error: compErr } = await resolved.client
    .from('facility_complaints')
    .select('*')
    .in('listing_id', [...listingIds])
    .order('created_at', { ascending: false });

  if (compErr) {
    return mapSupabaseError(compErr, 'Failed to load facility complaints.');
  }

  const rows = complaints ?? [];
  if (rows.length === 0) {
    return okResult([]);
  }

  const complaintIds = rows.map((c) => c.id);
  const { data: responses, error: respErr } = await resolved.client
    .from('facility_complaint_responses')
    .select('*')
    .in('complaint_id', complaintIds)
    .order('created_at', { ascending: true });

  if (respErr) {
    return mapSupabaseError(respErr, 'Failed to load complaint responses.');
  }

  const responsesByComplaint = new Map<string, FacilityComplaintResponseRow[]>();
  for (const r of responses ?? []) {
    const arr = responsesByComplaint.get(r.complaint_id) ?? [];
    arr.push(r);
    responsesByComplaint.set(r.complaint_id, arr);
  }

  return okResult(
    rows.map((complaint) => ({
      complaint,
      responses: responsesByComplaint.get(complaint.id) ?? [],
    }))
  );
}

export async function submitHostComplaintResponse(params: {
  complaint: FacilityComplaintRow;
  responderUserId: string;
  responderRole: Extract<DbComplaintActorRole, 'owner' | 'operator' | 'staff'>;
  message: string;
  nextStatus: 'response_submitted' | 'escalated';
  attachmentFiles?: readonly File[];
}): Promise<ServiceResult<FacilityComplaintThread>> {
  if (!params.message.trim()) {
    return createValidationError('Response message cannot be empty.');
  }

  const guard = canHostTransitionComplaintStatus(
    params.complaint.status,
    params.nextStatus
  );
  if (!guard.ok) {
    return guard as ServiceResult<FacilityComplaintThread>;
  }

  const resolved = resolveConfiguredClient<FacilityComplaintThread>();
  if (!resolved.ready) return resolved.failure;

  const uploadedPaths: string[] = [];
  for (const file of params.attachmentFiles ?? []) {
    const uploadRes = await uploadToBucket({
      bucket: 'complaint-evidence',
      userId: params.responderUserId,
      resourceId: params.complaint.listing_id,
      file,
    });
    if (!uploadRes.ok) {
      return uploadRes as ServiceResult<FacilityComplaintThread>;
    }
    uploadedPaths.push(uploadRes.data.storagePath);
  }

  const { data: insertedResp, error: insertErr } = await resolved.client
    .from('facility_complaint_responses')
    .insert({
      complaint_id: params.complaint.id,
      responder_user_id: params.responderUserId,
      responder_role: params.responderRole,
      message: params.message.trim(),
      attachment_paths: uploadedPaths,
    })
    .select('*')
    .single();

  if (insertErr || !insertedResp) {
    return mapSupabaseError(
      insertErr ?? { message: 'Failed to record complaint response.' },
      'Failed to submit complaint response.'
    );
  }

  const nextEvidence =
    uploadedPaths.length > 0
      ? [...(params.complaint.evidence_paths ?? []), ...uploadedPaths]
      : params.complaint.evidence_paths;

  const { data: updatedComplaint, error: updateErr } = await resolved.client
    .from('facility_complaints')
    .update({
      status: params.nextStatus,
      evidence_paths: nextEvidence,
    })
    .eq('id', params.complaint.id)
    .select('*')
    .single();

  if (updateErr || !updatedComplaint) {
    return mapSupabaseError(
      updateErr ?? { message: 'Response added, but status update failed.' },
      'Response added, but complaint status update failed.'
    );
  }

  const { data: allResponses } = await resolved.client
    .from('facility_complaint_responses')
    .select('*')
    .eq('complaint_id', params.complaint.id)
    .order('created_at', { ascending: true });

  return okResult({
    complaint: updatedComplaint,
    responses: allResponses ?? [insertedResp],
  });
}
