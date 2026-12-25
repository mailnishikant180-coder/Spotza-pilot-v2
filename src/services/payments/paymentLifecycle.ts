import type {
  DbBookingStatus,
  DbGatewayProvider,
  DbPaymentStatus,
  DbPaymentSubStatus,
} from '../../types/database.ts';

export type PaymentGatewayReadinessMode =
  | 'provider_pending'
  | 'gateway_configured';

export interface PaymentGatewayResolution {
  provider: DbGatewayProvider;
  readinessMode: PaymentGatewayReadinessMode;
  canInitiateLiveCharge: boolean;
  reason: string;
}

export interface PendingCheckoutDescriptor {
  bookingId: string;
  bookingReference: string;
  orderId: string;
  amount: number;
  currency: string;
  bookingStatus: DbBookingStatus;
  paymentStatus: DbPaymentStatus;
  paymentSubStatus: DbPaymentSubStatus;
  gatewayResolution: PaymentGatewayResolution;
  expiresAtIso: string;
}

const ALLOWED_PAYMENT_TRANSITIONS: Record<DbPaymentStatus, readonly DbPaymentStatus[]> = {
  unpaid: ['pending', 'processing', 'failed', 'expired', 'cash_pending'],
  pending: [
    'processing',
    'authorized',
    'succeeded',
    'captured',
    'failed',
    'expired',
    'cash_pending',
  ],
  processing: ['authorized', 'succeeded', 'captured', 'failed', 'expired'],
  authorized: ['succeeded', 'captured', 'failed', 'expired', 'refund_pending'],
  succeeded: ['refund_pending', 'refunded'],
  captured: ['refund_pending', 'refunded'],
  failed: ['pending', 'processing', 'expired'],
  expired: [],
  refund_pending: ['refunded', 'failed'],
  refunded: [],
  cash_pending: ['cash_collected', 'expired', 'failed'],
  cash_collected: ['refund_pending', 'refunded'],
};

/**
 * Verifies whether a payment lifecycle transition is permitted.
 * Terminal states (`refunded`, `expired`) never transition back to active payment.
 */
export function isValidPaymentTransition(
  currentStatus: DbPaymentStatus,
  targetStatus: DbPaymentStatus
): boolean {
  if (currentStatus === targetStatus) return true;
  return (ALLOWED_PAYMENT_TRANSITIONS[currentStatus] ?? []).includes(targetStatus);
}

/**
 * Derives authoritative booking & sub-payment states solely from verified payment status.
 */
export function deriveBookingStateFromPayment(
  paymentStatus: DbPaymentStatus
): {
  bookingStatus: DbBookingStatus;
  paymentSubStatus: DbPaymentSubStatus;
} {
  switch (paymentStatus) {
    case 'succeeded':
    case 'captured':
    case 'cash_collected':
      return {
        bookingStatus: 'confirmed',
        paymentSubStatus:
          paymentStatus === 'cash_collected' ? 'cash_collected' : 'verified',
      };
    case 'processing':
    case 'authorized':
      return { bookingStatus: 'awaiting_payment', paymentSubStatus: 'processing' };
    case 'failed':
      return { bookingStatus: 'payment_failed', paymentSubStatus: 'failed' };
    case 'expired':
      return { bookingStatus: 'expired', paymentSubStatus: 'failed' };
    case 'refund_pending':
    case 'refunded':
      return { bookingStatus: 'cancelled', paymentSubStatus: 'verified' };
    case 'cash_pending':
      return { bookingStatus: 'awaiting_payment', paymentSubStatus: 'cash_pending' };
    case 'pending':
    case 'unpaid':
    default:
      return { bookingStatus: 'awaiting_payment', paymentSubStatus: 'pending' };
  }
}

/**
 * Determines payment provider readiness without referencing or embedding any secret keys.
 */
export function resolvePaymentGatewayMode(
  configuredProvider?: string | null
): PaymentGatewayResolution {
  const normalized = (configuredProvider ?? '').trim().toLowerCase();
  if (
    normalized === 'razorpay' ||
    normalized === 'stripe' ||
    normalized === 'custom_partner'
  ) {
    return {
      provider: normalized,
      readinessMode: 'gateway_configured',
      canInitiateLiveCharge: true,
      reason: `Server-verified ${normalized} gateway configured for checkout.`,
    };
  }

  return {
    provider: 'provider_pending',
    readinessMode: 'provider_pending',
    canInitiateLiveCharge: false,
    reason:
      'Payment provider credentials and webhook verification endpoint are not configured yet; checkout remains in safe awaiting_payment state.',
  };
}

/**
 * Constructs a safe pending checkout descriptor after `create_atomic_booking` returns.
 * Never marks a reservation confirmed or paid on the client.
 */
export function buildPendingCheckoutDescriptor(params: {
  bookingId: string;
  bookingReference: string;
  amount: number;
  currency?: string;
  configuredProvider?: string | null;
  expiresInMinutes?: number;
}): PendingCheckoutDescriptor {
  const cleanId = params.bookingId.replace(/-/g, '');
  const expiresAtIso = new Date(
    Date.now() + Math.max(5, params.expiresInMinutes ?? 15) * 60_000
  ).toISOString();

  return {
    bookingId: params.bookingId,
    bookingReference: params.bookingReference,
    orderId: `pending_${cleanId}`,
    amount: Math.round((params.amount + Number.EPSILON) * 100) / 100,
    currency: (params.currency || 'INR').toUpperCase(),
    bookingStatus: 'awaiting_payment',
    paymentStatus: 'pending',
    paymentSubStatus: 'pending',
    gatewayResolution: resolvePaymentGatewayMode(params.configuredProvider),
    expiresAtIso,
  };
}
