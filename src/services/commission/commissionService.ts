import type {
  BookingFinancialBreakdownRow,
  CommissionRuleRow,
  OperatorCommissionAgreementRow,
  PayoutAccountRow,
  PayoutRequestRow,
} from '@/src/types/database';
import {
  createValidationError,
  failResult,
  mapSupabaseError,
  okResult,
  resolveConfiguredClient,
  type ServiceResult,
} from '../supabase/serviceUtils';

export interface PayoutRequestDraft {
  payoutAccountId: string;
  businessProfileId?: string | null;
  requestedAmount: number;
  currency?: string;
  referenceId?: string;
}

export function buildPayoutRequestInsertPayload(
  userId: string,
  draft: PayoutRequestDraft
) {
  const cleanAmount = Math.round(draft.requestedAmount * 100) / 100;
  const fallbackRef = `PAYOUT-${Date.now()}-${Math.floor(1000 + Math.random() * 9000)}`;

  return {
    user_id: userId,
    business_profile_id: draft.businessProfileId ?? null,
    payout_account_id: draft.payoutAccountId,
    reference_id: draft.referenceId?.trim() || fallbackRef,
    amount: cleanAmount,
    currency: (draft.currency || 'INR').toUpperCase(),
    payout_status: 'requested' as const,
    failure_reason: null,
    completed_at: null,
  };
}

export async function getActiveCommissionRules(): Promise<
  ServiceResult<readonly CommissionRuleRow[]>
> {
  const resolved = resolveConfiguredClient<readonly CommissionRuleRow[]>();
  if (!resolved.ready) return resolved.failure;

  const { data, error } = await resolved.client
    .from('commission_rules')
    .select('*')
    .eq('is_active', true)
    .order('priority', { ascending: true });

  if (error) {
    return mapSupabaseError(error, 'Failed to load commission rules.');
  }

  return okResult(data ?? []);
}

export async function getOperatorCommissionAgreements(): Promise<
  ServiceResult<readonly OperatorCommissionAgreementRow[]>
> {
  const resolved =
    resolveConfiguredClient<readonly OperatorCommissionAgreementRow[]>();
  if (!resolved.ready) return resolved.failure;

  const { data, error } = await resolved.client
    .from('operator_commission_agreements')
    .select('*')
    .eq('is_active', true)
    .order('created_at', { ascending: false });

  if (error) {
    return mapSupabaseError(
      error,
      'Failed to load operator commission agreements.'
    );
  }

  return okResult(data ?? []);
}

export async function getBookingFinancialBreakdown(
  bookingId: string
): Promise<ServiceResult<BookingFinancialBreakdownRow | null>> {
  if (!bookingId.trim()) {
    return createValidationError('Booking ID is required.');
  }

  const resolved = resolveConfiguredClient<BookingFinancialBreakdownRow | null>();
  if (!resolved.ready) return resolved.failure;

  const { data, error } = await resolved.client
    .from('booking_financial_breakdowns')
    .select('*')
    .eq('booking_id', bookingId)
    .maybeSingle();

  if (error) {
    return mapSupabaseError(
      error,
      'Failed to load booking financial breakdown.'
    );
  }

  return okResult(data);
}

export async function getOwnerPayoutAccounts(): Promise<
  ServiceResult<readonly PayoutAccountRow[]>
> {
  const resolved = resolveConfiguredClient<readonly PayoutAccountRow[]>();
  if (!resolved.ready) return resolved.failure;

  const {
    data: { user },
  } = await resolved.client.auth.getUser();

  if (!user) {
    return failResult('AUTHENTICATION_REQUIRED', 'Sign in is required.', 'supabase');
  }

  const { data, error } = await resolved.client
    .from('payout_accounts')
    .select('*')
    .eq('user_id', user.id)
    .order('is_default', { ascending: false });

  if (error) {
    return mapSupabaseError(error, 'Failed to load payout accounts.');
  }

  return okResult(data ?? []);
}

/**
 * Submits a payout request strictly in `requested` state using the signed-in
 * user's own session ID (enforced identically by RLS policy in migration 0010).
 */
export async function submitOwnerPayoutRequest(
  draft: PayoutRequestDraft
): Promise<ServiceResult<PayoutRequestRow>> {
  if (!draft.payoutAccountId.trim()) {
    return createValidationError('A verified payout account ID is required.');
  }
  if (!Number.isFinite(draft.requestedAmount) || draft.requestedAmount <= 0) {
    return createValidationError('Requested payout amount must be positive.');
  }

  const resolved = resolveConfiguredClient<PayoutRequestRow>();
  if (!resolved.ready) return resolved.failure;

  const {
    data: { user },
  } = await resolved.client.auth.getUser();

  if (!user) {
    return failResult('AUTHENTICATION_REQUIRED', 'Sign in is required.', 'supabase');
  }

  const insertPayload = buildPayoutRequestInsertPayload(user.id, draft);

  const { data, error } = await resolved.client
    .from('payout_requests')
    .insert(insertPayload)
    .select('*')
    .single();

  if (error) {
    return mapSupabaseError(error, 'Failed to submit payout request.');
  }

  return okResult(data);
}

export async function addOwnerPayoutAccount(input: {
  accountType: 'bank_account' | 'upi_id';
  accountHolderName: string;
  accountNumberMasked: string;
  bankName?: string | null;
  ifscOrRouting?: string | null;
  businessProfileId?: string | null;
  isDefault?: boolean;
}): Promise<ServiceResult<PayoutAccountRow>> {
  if (!input.accountHolderName.trim() || !input.accountNumberMasked.trim()) {
    return createValidationError(
      'Account holder name and bank account or UPI ID are required.'
    );
  }

  const resolved = resolveConfiguredClient<PayoutAccountRow>();
  if (!resolved.ready) return resolved.failure;

  const {
    data: { user },
  } = await resolved.client.auth.getUser();

  if (!user) {
    return failResult('AUTHENTICATION_REQUIRED', 'Sign in is required.', 'supabase');
  }

  const { data, error } = await resolved.client
    .from('payout_accounts')
    .insert({
      user_id: user.id,
      business_profile_id: input.businessProfileId ?? null,
      account_type: input.accountType,
      account_holder_name: input.accountHolderName.trim(),
      account_number_masked: input.accountNumberMasked.trim(),
      bank_name: input.bankName?.trim() || null,
      ifsc_or_routing: input.ifscOrRouting?.trim() || null,
      is_default: input.isDefault ?? false,
      is_verified: false,
    })
    .select('*')
    .single();

  if (error) {
    return mapSupabaseError(error, 'Failed to save payout account.');
  }

  return okResult(data);
}

export interface FacilityFinancialRow {
  listingId: string;
  bookingId: string;
  bookingReference: string;
  bookingStatus: string;
  paymentStatus: string;
  grossTotal: number;
  commissionDeduction: number;
  netOwnerPayout: number;
  currency: string;
  createdAt: string;
}

export interface HostEarningsLedgerSummary {
  grossRevenue: number;
  ownerCommissionTotal: number;
  netOwnerEarnings: number;
  pendingSettlementAmount: number;
  cashCollectedTotal: number;
  cashCommissionDue: number;
  totalWithdrawnOrRequested: number;
  availableBalance: number;
  currency: string;
  entries: readonly FacilityFinancialRow[];
  payoutAccounts: readonly PayoutAccountRow[];
  payoutRequests: readonly PayoutRequestRow[];
}

export async function getHostEarningsLedger(
  listingIds: readonly string[],
  userId: string
): Promise<ServiceResult<HostEarningsLedgerSummary>> {
  if (!userId.trim()) {
    return createValidationError('User ID is required.');
  }

  const resolved = resolveConfiguredClient<HostEarningsLedgerSummary>();
  if (!resolved.ready) return resolved.failure;

  const client = resolved.client;

  const [accountsRes, requestsRes] = await Promise.all([
    client
      .from('payout_accounts')
      .select('*')
      .eq('user_id', userId)
      .order('is_default', { ascending: false }),
    client
      .from('payout_requests')
      .select('*')
      .eq('user_id', userId)
      .order('created_at', { ascending: false }),
  ]);

  if (accountsRes.error) {
    return mapSupabaseError(accountsRes.error, 'Failed to load payout accounts.');
  }
  if (requestsRes.error) {
    return mapSupabaseError(requestsRes.error, 'Failed to load payout requests.');
  }

  if (listingIds.length === 0) {
    return okResult({
      grossRevenue: 0,
      ownerCommissionTotal: 0,
      netOwnerEarnings: 0,
      pendingSettlementAmount: 0,
      cashCollectedTotal: 0,
      cashCommissionDue: 0,
      totalWithdrawnOrRequested: 0,
      availableBalance: 0,
      currency: 'INR',
      entries: [],
      payoutAccounts: accountsRes.data ?? [],
      payoutRequests: requestsRes.data ?? [],
    });
  }

  const [bookingsRes, cashRes] = await Promise.all([
    client
      .from('bookings')
      .select(
        'id, booking_reference, listing_id, total_amount, base_amount, ev_charging_amount, booking_status, payment_status, currency, created_at'
      )
      .in('listing_id', [...listingIds])
      .order('created_at', { ascending: false }),
    client
      .from('cash_collection_ledger')
      .select('*')
      .in('listing_id', [...listingIds]),
  ]);

  if (bookingsRes.error) {
    return mapSupabaseError(bookingsRes.error, 'Failed to load booking ledger.');
  }

  const bookingRows = bookingsRes.data ?? [];
  const bookingIds = bookingRows.map((b) => b.id);

  let breakdowns: BookingFinancialBreakdownRow[] = [];
  if (bookingIds.length > 0) {
    const bdRes = await client
      .from('booking_financial_breakdowns')
      .select('*')
      .in('booking_id', bookingIds);
    if (!bdRes.error && bdRes.data) {
      breakdowns = bdRes.data;
    }
  }

  const bdMap = new Map<string, BookingFinancialBreakdownRow>();
  for (const bd of breakdowns) {
    bdMap.set(bd.booking_id, bd);
  }

  let grossRevenue = 0;
  let ownerCommissionTotal = 0;
  let netOwnerEarnings = 0;
  let pendingSettlementAmount = 0;
  const entries: FacilityFinancialRow[] = [];

  for (const b of bookingRows) {
    if (b.booking_status === 'cancelled' || b.booking_status === 'expired' || b.booking_status === 'payment_failed') {
      continue;
    }
    const bd = bdMap.get(b.id);
    const gross = Number(bd?.gross_total_amount ?? b.total_amount ?? 0);
    const comm = Number(bd?.owner_commission_amount ?? 0);
    const net = Number(
      bd?.net_owner_payout_amount ?? Math.max(0, Number(b.base_amount ?? 0) + Number(b.ev_charging_amount ?? 0) - comm)
    );

    if (b.payment_status === 'succeeded' || b.payment_status === 'captured') {
      grossRevenue += gross;
      ownerCommissionTotal += comm;
      netOwnerEarnings += net;
    } else if (b.payment_status === 'processing' || b.payment_status === 'authorized' || b.payment_status === 'pending') {
      pendingSettlementAmount += net;
    }

    entries.push({
      listingId: b.listing_id,
      bookingId: b.id,
      bookingReference: b.booking_reference,
      bookingStatus: b.booking_status,
      paymentStatus: b.payment_status,
      grossTotal: Math.round(gross * 100) / 100,
      commissionDeduction: Math.round(comm * 100) / 100,
      netOwnerPayout: Math.round(net * 100) / 100,
      currency: b.currency || 'INR',
      createdAt: b.created_at,
    });
  }

  let cashCollectedTotal = 0;
  let cashCommissionDue = 0;
  for (const c of cashRes.data ?? []) {
    if (c.collection_status === 'collected' || c.collection_status === 'settled') {
      cashCollectedTotal += Number(c.collected_amount ?? 0);
      cashCommissionDue += Number(c.commission_due_amount ?? 0);
    }
  }

  let totalWithdrawnOrRequested = 0;
  for (const pr of requestsRes.data ?? []) {
    if (pr.payout_status === 'requested' || pr.payout_status === 'processing' || pr.payout_status === 'successful') {
      totalWithdrawnOrRequested += Number(pr.amount ?? 0);
    }
  }

  const availableBalance = Math.max(
    0,
    Math.round((netOwnerEarnings - totalWithdrawnOrRequested) * 100) / 100
  );

  return okResult({
    grossRevenue: Math.round(grossRevenue * 100) / 100,
    ownerCommissionTotal: Math.round(ownerCommissionTotal * 100) / 100,
    netOwnerEarnings: Math.round(netOwnerEarnings * 100) / 100,
    pendingSettlementAmount: Math.round(pendingSettlementAmount * 100) / 100,
    cashCollectedTotal: Math.round(cashCollectedTotal * 100) / 100,
    cashCommissionDue: Math.round(cashCommissionDue * 100) / 100,
    totalWithdrawnOrRequested: Math.round(totalWithdrawnOrRequested * 100) / 100,
    availableBalance,
    currency: 'INR',
    entries,
    payoutAccounts: accountsRes.data ?? [],
    payoutRequests: requestsRes.data ?? [],
  });
}

