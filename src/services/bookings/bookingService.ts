import type {
  CalculateBookingQuoteResultRow,
  DbBookingStatus,
  DbDurationMode,
  DbPaymentStatus,
  DbVehicleType,
} from '@/src/types/database';
import {
  buildPendingCheckoutDescriptor,
  type PendingCheckoutDescriptor,
} from '../payments/paymentLifecycle';
import {
  createValidationError,
  failResult,
  mapSupabaseError,
  okResult,
  resolveConfiguredClient,
  type ServiceResult,
} from '../supabase/serviceUtils';

export const SAFE_STAFF_BOOKING_COLUMNS =
  'id,booking_reference,driver_user_id,listing_id,parking_space_id,vehicle_id,ev_charger_id,requires_ev_charging,start_datetime,end_datetime,vehicle_category,booking_duration_mode,base_amount,ev_charging_amount,service_fee_amount,tax_amount,total_amount,currency,booking_status,payment_status,payment_sub_status,refund_status,payment_method,cancellation_reason,expires_at,otp_attempts,otp_locked_until,cash_payment_status,entry_verified_at,exit_verified_at,chargeable_overtime_minutes,extra_time_charge,billing_mode,exit_settlement_status,amount_already_paid,final_parking_amount,amount_due,exit_settled_at,exit_settlement_reference,exit_settlement_method,created_at,updated_at';

export interface BookingCreationParams {
  /** Optional consistency check only; server & service always derive identity from active Supabase auth session. */
  driverUserId?: string;
  listingId: string;
  parkingSpaceId?: string | null;
  vehicleId?: string | null;
  startDatetime: string;
  endDatetime: string;
  vehicleCategory: DbVehicleType | string;
  durationMode: DbDurationMode;
  /** Preview values ignored by server quote calculation; kept for RPC signature compatibility. */
  baseAmount?: number;
  serviceFeeAmount?: number;
  taxAmount?: number;
  totalAmount?: number;
  bookingReference?: string;
  configuredProvider?: string | null;
}

export interface BookingCreationResponse {
  bookingId: string;
  bookingReference: string;
  bookingStatus: DbBookingStatus;
  paymentStatus: DbPaymentStatus;
  checkout: PendingCheckoutDescriptor;
}

export interface BookingRecord {
  id: string;
  bookingReference: string;
  driverUserId: string;
  listingId: string;
  parkingSpaceId?: string | null;
  vehicleId?: string | null;
  evChargerId?: string | null;
  requiresEvCharging: boolean;
  startDatetime: string;
  endDatetime: string;
  vehicleCategory: string;
  bookingDurationMode: string;
  baseAmount: number;
  evChargingAmount: number;
  serviceFeeAmount: number;
  taxAmount: number;
  totalAmount: number;
  currency: string;
  bookingStatus: string;
  paymentStatus: string;
  paymentSubStatus: string;
  refundStatus?: string;
  paymentMethod?: string;
  cancellationReason?: string | null;
  expiresAt?: string | null;
  entryOtp?: string | null;
  exitOtp?: string | null;
  otpAttempts?: number;
  otpLockedUntil?: string | null;
  cashPaymentStatus?: 'not_cash' | 'cash_due' | 'pending_collection' | 'paid_cash';
  entryVerifiedAt?: string | null;
  exitVerifiedAt?: string | null;
  chargeableOvertimeMinutes?: number;
  extraTimeCharge?: number;
  billingMode?: 'prepaid' | 'postpaid';
  exitSettlementStatus?:
    | 'not_started'
    | 'EXIT_OTP_VERIFIED'
    | 'EXIT_CHARGE_CALCULATED'
    | 'PAYMENT_PENDING'
    | 'PAYMENT_SUCCESSFUL'
    | 'CASH_SETTLED'
    | 'EXIT_COMPLETED';
  amountAlreadyPaid?: number;
  finalParkingAmount?: number;
  amountDue?: number;
  exitSettledAt?: string | null;
  exitSettlementReference?: string | null;
  exitSettlementMethod?: string | null;
  createdAt: string;
}

const ALLOWED_VEHICLE_CATEGORIES = new Set<string>([
  'two_wheeler',
  'car',
  'suv',
  'commercial',
]);

const ALLOWED_DURATION_MODES = new Set<string>([
  'hourly',
  'daily',
  'weekly',
  'monthly',
  'custom',
]);

export const bookingService = {
  async calculateBookingQuote(params: {
    listingId: string;
    vehicleCategory: DbVehicleType | string;
    durationMode: DbDurationMode;
    startDatetime: string;
    endDatetime: string;
    evChargingAmount?: number;
  }): Promise<ServiceResult<CalculateBookingQuoteResultRow>> {
    if (!params.listingId.trim()) {
      return createValidationError('Listing ID is required for quote calculation.');
    }
    if (!ALLOWED_VEHICLE_CATEGORIES.has(params.vehicleCategory)) {
      return createValidationError('Unsupported vehicle category for quote.');
    }
    if (!ALLOWED_DURATION_MODES.has(params.durationMode)) {
      return createValidationError('Unsupported duration mode for quote.');
    }

    const resolved = resolveConfiguredClient<CalculateBookingQuoteResultRow>();
    if (!resolved.ready) return resolved.failure;

    const { data, error } = await resolved.client.rpc('calculate_booking_quote', {
      p_listing_id: params.listingId,
      p_vehicle_category: params.vehicleCategory,
      p_duration_mode: params.durationMode,
      p_start_datetime: params.startDatetime,
      p_end_datetime: params.endDatetime,
      p_ev_charging_amount: params.evChargingAmount ?? 0,
    });

    if (error) {
      return mapSupabaseError(error, 'Failed to calculate server booking quote.');
    }

    const row = (data ?? [])[0];
    if (!row || !row.ok) {
      return failResult(
        'VALIDATION_ERROR',
        row?.error_message || 'Unable to compute booking quote.',
        'supabase',
        row?.error_code ?? undefined
      );
    }

    return okResult(row);
  },

  async createAtomicBooking(
    params: BookingCreationParams
  ): Promise<ServiceResult<BookingCreationResponse>> {
    if (!params.listingId.trim()) {
      return createValidationError('Listing ID is required.');
    }

    const startMs = Date.parse(params.startDatetime);
    const endMs = Date.parse(params.endDatetime);
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) {
      return createValidationError(
        'Booking end date/time must be strictly after start date/time.'
      );
    }

    if (!ALLOWED_VEHICLE_CATEGORIES.has(params.vehicleCategory)) {
      return createValidationError('Invalid vehicle category.');
    }
    if (!ALLOWED_DURATION_MODES.has(params.durationMode)) {
      return createValidationError('Invalid duration mode.');
    }

    const resolved = resolveConfiguredClient<BookingCreationResponse>();
    if (!resolved.ready) {
      return resolved.failure;
    }

    const {
      data: { user: activeUser },
      error: authError,
    } = await resolved.client.auth.getUser();

    if (authError || !activeUser) {
      return failResult(
        'AUTHENTICATION_REQUIRED',
        'Authenticated driver session is required to create a booking.',
        'supabase',
        'UNAUTHORIZED'
      );
    }

    if (params.driverUserId && params.driverUserId !== activeUser.id) {
      return failResult(
        'PERMISSION_DENIED',
        'Cannot create a booking on behalf of another user account.',
        'supabase',
        'FORBIDDEN_USER_MISMATCH'
      );
    }

    const safeReference =
      params.bookingReference?.trim() ||
      `SPT-${Math.floor(100000 + Math.random() * 900000)}`;

    const { data, error } = await resolved.client.rpc('create_atomic_booking', {
      p_driver_user_id: activeUser.id,
      p_listing_id: params.listingId,
      p_parking_space_id: params.parkingSpaceId ?? null,
      p_vehicle_id: params.vehicleId ?? null,
      p_start_datetime: params.startDatetime,
      p_end_datetime: params.endDatetime,
      p_vehicle_category: params.vehicleCategory,
      p_duration_mode: params.durationMode,
      p_base_amount: params.baseAmount ?? 0,
      p_service_fee_amount: params.serviceFeeAmount ?? 0,
      p_tax_amount: params.taxAmount ?? 0,
      p_total_amount: params.totalAmount ?? 0,
      p_booking_reference: safeReference,
    });

    if (error) {
      return mapSupabaseError(
        error,
        'Failed to create atomic booking due to database error.'
      );
    }

    const rows = data ?? [];
    const firstRow = rows[0];
    if (
      !firstRow ||
      firstRow.booking_status === 'error' ||
      !firstRow.booking_id ||
      !firstRow.booking_reference
    ) {
      const code = firstRow?.error_code ?? undefined;
      const errorCode =
        code === 'FORBIDDEN_USER_MISMATCH'
          ? ('PERMISSION_DENIED' as const)
          : code === 'UNAUTHORIZED'
            ? ('AUTHENTICATION_REQUIRED' as const)
            : code === 'INVALID_TIME_RANGE' ||
                code === 'INVALID_VEHICLE' ||
                code === 'INVALID_SPACE'
              ? ('VALIDATION_ERROR' as const)
              : ('CONFLICT' as const);

      return failResult(
        errorCode,
        firstRow?.error_message ||
          'Booking failed due to slot conflict or inactive listing.',
        'supabase',
        code
      );
    }

    const { data: createdBooking, error: fetchError } = await resolved.client
      .from('bookings')
      .select('total_amount, currency')
      .eq('id', firstRow.booking_id)
      .maybeSingle();

    if (fetchError || !createdBooking || !Number.isFinite(Number(createdBooking.total_amount))) {
      return failResult(
        'VALIDATION_ERROR',
        'Failed to retrieve authoritative server pricing for checkout descriptor.',
        'supabase',
        'PRICING_RETRIEVAL_FAILED'
      );
    }

    const authoritativeAmount = Number(createdBooking.total_amount);
    const authoritativeCurrency = createdBooking.currency || 'INR';

    const checkout = buildPendingCheckoutDescriptor({
      bookingId: firstRow.booking_id,
      bookingReference: firstRow.booking_reference,
      amount: authoritativeAmount,
      currency: authoritativeCurrency,
      configuredProvider: params.configuredProvider,
    });

    return okResult({
      bookingId: firstRow.booking_id,
      bookingReference: firstRow.booking_reference,
      bookingStatus: (firstRow.booking_status as DbBookingStatus) || 'awaiting_payment',
      paymentStatus: 'pending',
      checkout,
    });
  },

  async cancelBooking(
    bookingId: string,
    reason?: string
  ): Promise<ServiceResult<{ bookingStatus: string; paymentStatus: string }>> {
    if (!bookingId.trim()) {
      return createValidationError('Booking ID is required for cancellation.');
    }

    const resolved = resolveConfiguredClient<{
      bookingStatus: string;
      paymentStatus: string;
    }>();
    if (!resolved.ready) return resolved.failure;

    const { data, error } = await resolved.client.rpc('cancel_user_booking', {
      p_booking_id: bookingId,
      p_reason: reason?.trim() || null,
    });

    if (error) {
      return mapSupabaseError(error, 'Failed to cancel booking.');
    }

    const row = (data ?? [])[0];
    if (!row || !row.ok) {
      return failResult(
        row?.error_code === 'FORBIDDEN' ? 'PERMISSION_DENIED' : 'CONFLICT',
        row?.error_message || 'Booking cancellation failed.',
        'supabase',
        row?.error_code ?? undefined
      );
    }

    return okResult({
      bookingStatus: row.booking_status ?? 'cancelled',
      paymentStatus: row.payment_status ?? 'expired',
    });
  },

  async fetchBookingsForUser(
    userId?: string
  ): Promise<ServiceResult<BookingRecord[]>> {
    const resolved = resolveConfiguredClient<BookingRecord[]>();
    if (!resolved.ready) {
      return resolved.failure;
    }

    const {
      data: { user: activeUser },
    } = await resolved.client.auth.getUser();

    if (!activeUser) {
      return failResult('AUTHENTICATION_REQUIRED', 'Sign in is required.', 'supabase');
    }

    if (userId && userId !== activeUser.id) {
      return failResult(
        'PERMISSION_DENIED',
        'Cannot read bookings belonging to another user.',
        'supabase',
        'FORBIDDEN_USER_MISMATCH'
      );
    }

    const { data, error } = await resolved.client
      .from('bookings')
      .select('*')
      .eq('driver_user_id', activeUser.id)
      .order('created_at', { ascending: false });

    if (error) {
      return mapSupabaseError(error, 'Failed to fetch bookings.');
    }

    const mapped: BookingRecord[] = (data ?? []).map((b) => ({
      id: b.id,
      bookingReference: b.booking_reference,
      driverUserId: b.driver_user_id,
      listingId: b.listing_id,
      parkingSpaceId: b.parking_space_id,
      vehicleId: b.vehicle_id,
      evChargerId: b.ev_charger_id ?? null,
      requiresEvCharging: Boolean(b.requires_ev_charging),
      startDatetime: b.start_datetime,
      endDatetime: b.end_datetime,
      vehicleCategory: b.vehicle_category,
      bookingDurationMode: b.booking_duration_mode,
      baseAmount: Number(b.base_amount),
      evChargingAmount: Number(b.ev_charging_amount || 0),
      serviceFeeAmount: Number(b.service_fee_amount || 0),
      taxAmount: Number(b.tax_amount || 0),
      totalAmount: Number(b.total_amount),
      currency: b.currency || 'INR',
      bookingStatus: b.booking_status,
      paymentStatus: b.payment_status,
      paymentSubStatus: b.payment_sub_status || 'pending',
      refundStatus: b.refund_status,
      paymentMethod: b.payment_method ?? undefined,
      cancellationReason: b.cancellation_reason ?? null,
      expiresAt: b.expires_at ?? null,
      entryOtp: b.entry_otp ?? null,
      exitOtp: b.exit_otp ?? null,
      otpAttempts: Number(b.otp_attempts ?? 0),
      otpLockedUntil: b.otp_locked_until ?? null,
      cashPaymentStatus: b.cash_payment_status ?? 'not_cash',
      entryVerifiedAt: b.entry_verified_at ?? null,
      exitVerifiedAt: b.exit_verified_at ?? null,
      chargeableOvertimeMinutes: Number(b.chargeable_overtime_minutes ?? 0),
      extraTimeCharge: Number(b.extra_time_charge ?? 0),
      billingMode:
        (b as unknown as Record<string, unknown>).billing_mode === 'prepaid'
          ? 'prepaid'
          : (b.payment_status === 'succeeded' || b.payment_status === 'captured') && b.payment_method !== 'cash'
            ? 'prepaid'
            : 'postpaid',
      exitSettlementStatus: ((b as unknown as Record<string, unknown>).exit_settlement_status as BookingRecord['exitSettlementStatus']) ?? 'not_started',
      amountAlreadyPaid: Number((b as unknown as Record<string, unknown>).amount_already_paid ?? 0),
      finalParkingAmount: Number((b as unknown as Record<string, unknown>).final_parking_amount ?? (Number(b.total_amount) + Number(b.extra_time_charge ?? 0))),
      amountDue: Number((b as unknown as Record<string, unknown>).amount_due ?? 0),
      exitSettledAt: ((b as unknown as Record<string, unknown>).exit_settled_at as string | null) ?? null,
      exitSettlementReference: ((b as unknown as Record<string, unknown>).exit_settlement_reference as string | null) ?? null,
      exitSettlementMethod: ((b as unknown as Record<string, unknown>).exit_settlement_method as string | null) ?? null,
      createdAt: b.created_at,
    }));

    return okResult(mapped);
  },

  async fetchHostBookingsForListings(
    listingIds: readonly string[]
  ): Promise<ServiceResult<readonly BookingRecord[]>> {
    if (listingIds.length === 0) {
      return okResult([]);
    }

    const resolved = resolveConfiguredClient<readonly BookingRecord[]>();
    if (!resolved.ready) {
      return resolved.failure;
    }

    // Security: NEVER select entry_otp or exit_otp in owner/staff/gatekeeper queries.
    const { data, error } = await resolved.client
      .from('bookings')
      .select(SAFE_STAFF_BOOKING_COLUMNS)
      .in('listing_id', [...listingIds])
      .order('start_datetime', { ascending: false });

    if (error) {
      return mapSupabaseError(error, 'Failed to load facility bookings.');
    }

    const mapped: BookingRecord[] = (data ?? []).map((b) => ({
      id: b.id,
      bookingReference: b.booking_reference,
      driverUserId: b.driver_user_id,
      listingId: b.listing_id,
      parkingSpaceId: b.parking_space_id,
      vehicleId: b.vehicle_id,
      evChargerId: b.ev_charger_id ?? null,
      requiresEvCharging: Boolean(b.requires_ev_charging),
      startDatetime: b.start_datetime,
      endDatetime: b.end_datetime,
      vehicleCategory: b.vehicle_category,
      bookingDurationMode: b.booking_duration_mode,
      baseAmount: Number(b.base_amount),
      evChargingAmount: Number(b.ev_charging_amount || 0),
      serviceFeeAmount: Number(b.service_fee_amount || 0),
      taxAmount: Number(b.tax_amount || 0),
      totalAmount: Number(b.total_amount),
      currency: b.currency || 'INR',
      bookingStatus: b.booking_status,
      paymentStatus: b.payment_status,
      paymentSubStatus: b.payment_sub_status || 'pending',
      refundStatus: b.refund_status,
      paymentMethod: b.payment_method ?? undefined,
      cancellationReason: b.cancellation_reason ?? null,
      expiresAt: b.expires_at ?? null,
      entryOtp: null,
      exitOtp: null,
      otpAttempts: Number(b.otp_attempts ?? 0),
      otpLockedUntil: b.otp_locked_until ?? null,
      cashPaymentStatus: b.cash_payment_status ?? 'not_cash',
      entryVerifiedAt: b.entry_verified_at ?? null,
      exitVerifiedAt: b.exit_verified_at ?? null,
      chargeableOvertimeMinutes: Number(b.chargeable_overtime_minutes ?? 0),
      extraTimeCharge: Number(b.extra_time_charge ?? 0),
      billingMode:
        (b as unknown as Record<string, unknown>).billing_mode === 'prepaid'
          ? 'prepaid'
          : (b.payment_status === 'succeeded' || b.payment_status === 'captured') && b.payment_method !== 'cash'
            ? 'prepaid'
            : 'postpaid',
      exitSettlementStatus: ((b as unknown as Record<string, unknown>).exit_settlement_status as BookingRecord['exitSettlementStatus']) ?? 'not_started',
      amountAlreadyPaid: Number((b as unknown as Record<string, unknown>).amount_already_paid ?? 0),
      finalParkingAmount: Number((b as unknown as Record<string, unknown>).final_parking_amount ?? (Number(b.total_amount) + Number(b.extra_time_charge ?? 0))),
      amountDue: Number((b as unknown as Record<string, unknown>).amount_due ?? 0),
      exitSettledAt: ((b as unknown as Record<string, unknown>).exit_settled_at as string | null) ?? null,
      exitSettlementReference: ((b as unknown as Record<string, unknown>).exit_settlement_reference as string | null) ?? null,
      exitSettlementMethod: ((b as unknown as Record<string, unknown>).exit_settlement_method as string | null) ?? null,
      createdAt: b.created_at,
    }));

    return okResult(mapped);
  },
};

