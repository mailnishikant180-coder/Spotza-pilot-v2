import type {
  BookingFinancialBreakdownRow,
  BookingRow,
  BusinessProfileRow,
  CommissionRuleRow,
  FacilityComplaintRow,
  ManualBypassAuditRow,
  ParkingListingRow,
  ProfileRow,
  RefundRequestRow,
} from '../../types/database';
import {
  createValidationError,
  failResult,
  mapSupabaseError,
  okResult,
  resolveConfiguredClient,
  type ServiceResult,
} from '../supabase/serviceUtils';

export interface AdminOverviewSnapshot {
  totalUsers: number;
  totalDrivers: number;
  totalBusinessPartners: number;
  totalListings: number;
  pendingListings: number;
  activeListings: number;
  totalBookings: number;
  confirmedOrActiveBookings: number;
  pendingRefundRequests: number;
  openComplaints: number;
  pendingBypassAudits: number;
  grossCapturedAmount: number;
}

export interface AdminOperationsPort {
  fetchOverviewSnapshot(): Promise<ServiceResult<AdminOverviewSnapshot>>;
  listUserProfiles(): Promise<ServiceResult<readonly ProfileRow[]>>;
  listBusinessPartners(): Promise<ServiceResult<readonly BusinessProfileRow[]>>;
  listListingsForReview(): Promise<ServiceResult<readonly ParkingListingRow[]>>;
  reviewListing(params: {
    listingId: string;
    decision: 'approve' | 'reject' | 'suspend';
    notes?: string;
  }): Promise<ServiceResult<{ status: string }>>;
  listRecentBookings(): Promise<ServiceResult<readonly BookingRow[]>>;
  listFinancialBreakdowns(): Promise<ServiceResult<readonly BookingFinancialBreakdownRow[]>>;
  listCommissionRules(): Promise<ServiceResult<readonly CommissionRuleRow[]>>;
  upsertCommissionRule(params: {
    id?: string;
    ruleName: string;
    city?: string | null;
    locality?: string | null;
    commissionPercent: number;
    commissionPayer: 'driver' | 'owner' | 'split';
    taxPercent: number;
    isActive: boolean;
  }): Promise<ServiceResult<CommissionRuleRow>>;
  listRefundRequests(): Promise<ServiceResult<readonly RefundRequestRow[]>>;
  reviewRefundRequest(params: {
    refundId: string;
    decision: 'approve' | 'reject' | 'complete';
    rejectionReason?: string;
  }): Promise<ServiceResult<{ refundStatus: string }>>;
  listComplaints(): Promise<ServiceResult<readonly FacilityComplaintRow[]>>;
  updateComplaintStatus(params: {
    complaintId: string;
    status: 'under_review' | 'escalated' | 'resolved' | 'rejected' | 'closed';
    resolutionNotes?: string;
  }): Promise<ServiceResult<FacilityComplaintRow>>;
  listBypassAudits(): Promise<ServiceResult<readonly ManualBypassAuditRow[]>>;
  resolveBypassAudit(params: {
    auditId: string;
    status: 'investigated' | 'resolved';
    notes?: string;
  }): Promise<ServiceResult<ManualBypassAuditRow>>;
}

export class SupabaseAdminOperationsAdapter implements AdminOperationsPort {
  async fetchOverviewSnapshot(): Promise<ServiceResult<AdminOverviewSnapshot>> {
    const resolved = resolveConfiguredClient<AdminOverviewSnapshot>();
    if (!resolved.ready) return resolved.failure;

    const [
      profilesRes,
      partnersRes,
      listingsRes,
      bookingsRes,
      refundsRes,
      complaintsRes,
      bypassRes,
    ] = await Promise.all([
      resolved.client.from('profiles').select('id', { count: 'exact', head: true }),
      resolved.client
        .from('business_profiles')
        .select('id', { count: 'exact', head: true }),
      resolved.client.from('parking_listings').select('id, status'),
      resolved.client
        .from('bookings')
        .select('id, booking_status, payment_status, total_amount'),
      resolved.client
        .from('refund_requests')
        .select('refund_id, refund_status')
        .in('refund_status', ['refund_requested', 'admin_review', 'admin_approved']),
      resolved.client
        .from('facility_complaints')
        .select('id, status')
        .in('status', ['submitted', 'under_review', 'response_submitted', 'escalated']),
      resolved.client
        .from('manual_bypass_audits')
        .select('audit_id, investigation_status')
        .eq('investigation_status', 'pending'),
    ]);

    if (profilesRes.error) {
      return mapSupabaseError(profilesRes.error, 'Failed to load admin overview.');
    }

    const listings = listingsRes.data ?? [];
    const bookings = bookingsRes.data ?? [];
    const grossCapturedAmount = bookings.reduce((sum, b) => {
      if (
        b.payment_status === 'succeeded' ||
        b.payment_status === 'captured' ||
        b.payment_status === 'cash_collected'
      ) {
        return sum + Number(b.total_amount || 0);
      }
      return sum;
    }, 0);

    return okResult({
      totalUsers: profilesRes.count ?? 0,
      totalDrivers: profilesRes.count ?? 0,
      totalBusinessPartners: partnersRes.count ?? 0,
      totalListings: listings.length,
      pendingListings: listings.filter((l) => l.status === 'pending_approval').length,
      activeListings: listings.filter((l) => l.status === 'active').length,
      totalBookings: bookings.length,
      confirmedOrActiveBookings: bookings.filter(
        (b) => b.booking_status === 'confirmed' || b.booking_status === 'active'
      ).length,
      pendingRefundRequests: (refundsRes.data ?? []).length,
      openComplaints: (complaintsRes.data ?? []).length,
      pendingBypassAudits: (bypassRes.data ?? []).length,
      grossCapturedAmount: Math.round((grossCapturedAmount + Number.EPSILON) * 100) / 100,
    });
  }

  async listUserProfiles(): Promise<ServiceResult<readonly ProfileRow[]>> {
    const resolved = resolveConfiguredClient<readonly ProfileRow[]>();
    if (!resolved.ready) return resolved.failure;

    const { data, error } = await resolved.client
      .from('profiles')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(200);

    if (error) return mapSupabaseError(error, 'Failed to list user profiles.');
    return okResult(data ?? []);
  }

  async listBusinessPartners(): Promise<ServiceResult<readonly BusinessProfileRow[]>> {
    const resolved = resolveConfiguredClient<readonly BusinessProfileRow[]>();
    if (!resolved.ready) return resolved.failure;

    const { data, error } = await resolved.client
      .from('business_profiles')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(200);

    if (error) return mapSupabaseError(error, 'Failed to list business partners.');
    return okResult(data ?? []);
  }

  async listListingsForReview(): Promise<ServiceResult<readonly ParkingListingRow[]>> {
    const resolved = resolveConfiguredClient<readonly ParkingListingRow[]>();
    if (!resolved.ready) return resolved.failure;

    const { data, error } = await resolved.client
      .from('parking_listings')
      .select('*')
      .order('updated_at', { ascending: false })
      .limit(200);

    if (error) return mapSupabaseError(error, 'Failed to list parking facilities.');
    return okResult(data ?? []);
  }

  async reviewListing(params: {
    listingId: string;
    decision: 'approve' | 'reject' | 'suspend';
    notes?: string;
  }): Promise<ServiceResult<{ status: string }>> {
    if (!params.listingId.trim()) {
      return createValidationError('Listing ID is required.');
    }
    const resolved = resolveConfiguredClient<{ status: string }>();
    if (!resolved.ready) return resolved.failure;

    const { data, error } = await resolved.client.rpc('admin_review_listing', {
      p_listing_id: params.listingId,
      p_decision: params.decision,
      p_notes: params.notes?.trim() || null,
    });

    if (error) return mapSupabaseError(error, 'Failed to review listing.');

    const row = (data ?? [])[0];
    if (!row || !row.ok) {
      return failResult(
        row?.error_code === 'FORBIDDEN' ? 'PERMISSION_DENIED' : 'VALIDATION_ERROR',
        row?.error_message || 'Listing review rejected.',
        'supabase',
        row?.error_code ?? undefined
      );
    }

    return okResult({ status: row.status ?? 'active' });
  }

  async listRecentBookings(): Promise<ServiceResult<readonly BookingRow[]>> {
    const resolved = resolveConfiguredClient<readonly BookingRow[]>();
    if (!resolved.ready) return resolved.failure;

    const { data, error } = await resolved.client
      .from('bookings')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(200);

    if (error) return mapSupabaseError(error, 'Failed to list platform bookings.');
    return okResult(data ?? []);
  }

  async listFinancialBreakdowns(): Promise<
    ServiceResult<readonly BookingFinancialBreakdownRow[]>
  > {
    const resolved = resolveConfiguredClient<readonly BookingFinancialBreakdownRow[]>();
    if (!resolved.ready) return resolved.failure;

    const { data, error } = await resolved.client
      .from('booking_financial_breakdowns')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(200);

    if (error) return mapSupabaseError(error, 'Failed to list financial breakdowns.');
    return okResult(data ?? []);
  }

  async listCommissionRules(): Promise<ServiceResult<readonly CommissionRuleRow[]>> {
    const resolved = resolveConfiguredClient<readonly CommissionRuleRow[]>();
    if (!resolved.ready) return resolved.failure;

    const { data, error } = await resolved.client
      .from('commission_rules')
      .select('*')
      .order('priority', { ascending: true });

    if (error) return mapSupabaseError(error, 'Failed to list commission rules.');
    return okResult(data ?? []);
  }

  async upsertCommissionRule(params: {
    id?: string;
    ruleName: string;
    city?: string | null;
    locality?: string | null;
    commissionPercent: number;
    commissionPayer: 'driver' | 'owner' | 'split';
    taxPercent: number;
    isActive: boolean;
  }): Promise<ServiceResult<CommissionRuleRow>> {
    if (!params.ruleName.trim()) {
      return createValidationError('Commission rule name is required.');
    }
    if (params.commissionPercent < 0 || params.commissionPercent > 50) {
      return createValidationError('Commission percent must be between 0 and 50.');
    }

    const resolved = resolveConfiguredClient<CommissionRuleRow>();
    if (!resolved.ready) return resolved.failure;

    const driverShare =
      params.commissionPayer === 'driver'
        ? 100
        : params.commissionPayer === 'split'
          ? 50
          : 0;
    const ownerShare = 100 - driverShare;

    const payload = {
      rule_name: params.ruleName.trim(),
      description: `${params.city ?? 'Global'} (${params.locality ?? 'All localities'}) commission policy`,
      city: params.city?.trim() || null,
      locality: params.locality?.trim() || null,
      commission_percent: params.commissionPercent,
      commission_payer: params.commissionPayer,
      driver_share_percent: driverShare,
      owner_share_percent: ownerShare,
      tax_percent: params.taxPercent,
      is_active: params.isActive,
    };

    const query = params.id
      ? resolved.client
          .from('commission_rules')
          .update(payload)
          .eq('id', params.id)
          .select('*')
          .single()
      : resolved.client.from('commission_rules').insert(payload).select('*').single();

    const { data, error } = await query;
    if (error) return mapSupabaseError(error, 'Failed to save commission rule.');
    return okResult(data);
  }

  async listRefundRequests(): Promise<ServiceResult<readonly RefundRequestRow[]>> {
    const resolved = resolveConfiguredClient<readonly RefundRequestRow[]>();
    if (!resolved.ready) return resolved.failure;

    const { data, error } = await resolved.client
      .from('refund_requests')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(200);

    if (error) return mapSupabaseError(error, 'Failed to list refund requests.');
    return okResult(data ?? []);
  }

  async reviewRefundRequest(params: {
    refundId: string;
    decision: 'approve' | 'reject' | 'complete';
    rejectionReason?: string;
  }): Promise<ServiceResult<{ refundStatus: string }>> {
    const resolved = resolveConfiguredClient<{ refundStatus: string }>();
    if (!resolved.ready) return resolved.failure;

    const { data, error } = await resolved.client.rpc('admin_review_refund_request', {
      p_refund_id: params.refundId,
      p_decision: params.decision,
      p_rejection_reason: params.rejectionReason?.trim() || null,
    });

    if (error) return mapSupabaseError(error, 'Failed to review refund request.');

    const row = (data ?? [])[0];
    if (!row || !row.ok) {
      return failResult(
        row?.error_code === 'FORBIDDEN' ? 'PERMISSION_DENIED' : 'VALIDATION_ERROR',
        row?.error_message || 'Refund review failed.',
        'supabase',
        row?.error_code ?? undefined
      );
    }

    return okResult({ refundStatus: row.refund_status ?? 'admin_approved' });
  }

  async listComplaints(): Promise<ServiceResult<readonly FacilityComplaintRow[]>> {
    const resolved = resolveConfiguredClient<readonly FacilityComplaintRow[]>();
    if (!resolved.ready) return resolved.failure;

    const { data, error } = await resolved.client
      .from('facility_complaints')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(200);

    if (error) return mapSupabaseError(error, 'Failed to list complaints.');
    return okResult(data ?? []);
  }

  async updateComplaintStatus(params: {
    complaintId: string;
    status: 'under_review' | 'escalated' | 'resolved' | 'rejected' | 'closed';
    resolutionNotes?: string;
  }): Promise<ServiceResult<FacilityComplaintRow>> {
    const resolved = resolveConfiguredClient<FacilityComplaintRow>();
    if (!resolved.ready) return resolved.failure;

    const { data, error } = await resolved.client
      .from('facility_complaints')
      .update({
        status: params.status,
        resolution_notes: params.resolutionNotes?.trim() || null,
      })
      .eq('id', params.complaintId)
      .select('*')
      .single();

    if (error) return mapSupabaseError(error, 'Failed to update complaint status.');
    return okResult(data);
  }

  async listBypassAudits(): Promise<ServiceResult<readonly ManualBypassAuditRow[]>> {
    const resolved = resolveConfiguredClient<readonly ManualBypassAuditRow[]>();
    if (!resolved.ready) return resolved.failure;

    const { data, error } = await resolved.client
      .from('manual_bypass_audits')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(200);

    if (error) return mapSupabaseError(error, 'Failed to list manual bypass audits.');
    return okResult(data ?? []);
  }

  async resolveBypassAudit(params: {
    auditId: string;
    status: 'investigated' | 'resolved';
    notes?: string;
  }): Promise<ServiceResult<ManualBypassAuditRow>> {
    const resolved = resolveConfiguredClient<ManualBypassAuditRow>();
    if (!resolved.ready) return resolved.failure;

    const { data, error } = await resolved.client
      .from('manual_bypass_audits')
      .update({
        investigation_status: params.status,
        investigation_notes: params.notes?.trim() || null,
      })
      .eq('audit_id', params.auditId)
      .select('*')
      .single();

    if (error) return mapSupabaseError(error, 'Failed to resolve manual bypass audit.');
    return okResult(data);
  }
}

export const adminOperationsService: AdminOperationsPort =
  new SupabaseAdminOperationsAdapter();
