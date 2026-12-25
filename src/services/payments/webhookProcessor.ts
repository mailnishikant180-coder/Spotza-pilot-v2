import type {
  DbBookingStatus,
  DbPaymentStatus,
  DbPaymentSubStatus,
} from '../../types/database.ts';
import {
  deriveBookingStateFromPayment,
  isValidPaymentTransition,
} from './paymentLifecycle.ts';

export type SupportedWebhookProvider = 'razorpay' | 'stripe' | 'custom_partner';

export interface IncomingWebhookInput {
  provider: SupportedWebhookProvider;
  eventId: string;
  eventType: string;
  orderId: string;
  providerPaymentId?: string | null;
  targetPaymentStatus: DbPaymentStatus;
  amount: number;
  currency: string;
  rawBody: string;
  signatureHeader: string | null;
  webhookSecret: string;
  rawPayload?: Record<string, unknown>;
}

export interface StoredPaymentSnapshot {
  paymentId: string;
  bookingId: string;
  orderId: string;
  amount: number;
  currency: string;
  status: DbPaymentStatus;
  bookingStatus: DbBookingStatus;
  paymentSubStatus: DbPaymentSubStatus;
}

export interface WebhookPersistenceStore {
  hasProcessedEvent(provider: SupportedWebhookProvider, eventId: string): Promise<boolean>;
  recordEventOutcome(entry: {
    provider: SupportedWebhookProvider;
    eventId: string;
    eventType: string;
    orderId: string;
    providerPaymentId: string | null;
    signatureVerified: boolean;
    payloadSha256: string;
    processingStatus:
      | 'processed'
      | 'ignored_duplicate'
      | 'rejected_signature'
      | 'rejected_mismatch'
      | 'failed';
    errorReason?: string;
  }): Promise<void>;
  findPaymentByOrderId(orderId: string): Promise<StoredPaymentSnapshot | null>;
  applyVerifiedTransition(update: {
    paymentId: string;
    bookingId: string;
    provider: SupportedWebhookProvider;
    providerPaymentId: string | null;
    previousPaymentStatus: DbPaymentStatus;
    newPaymentStatus: DbPaymentStatus;
    newBookingStatus: DbBookingStatus;
    newPaymentSubStatus: DbPaymentSubStatus;
    amount: number;
    currency: string;
    eventId: string;
  }): Promise<void>;
}

export interface WebhookProcessResult {
  ok: boolean;
  processingStatus:
    | 'processed'
    | 'ignored_duplicate'
    | 'rejected_signature'
    | 'rejected_mismatch'
    | 'failed';
  bookingId: string | null;
  paymentStatus: DbPaymentStatus | null;
  bookingStatus: DbBookingStatus | null;
  errorCode?: string;
  errorMessage?: string;
}

function getWebCrypto(): Crypto {
  if (typeof globalThis.crypto !== 'undefined' && globalThis.crypto.subtle) {
    return globalThis.crypto;
  }
  throw new Error('Web Crypto API is required for webhook signature verification.');
}

function bytesToHex(bytes: ArrayBuffer | Uint8Array): string {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  return Array.from(arr)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function sha256Hex(payload: string): Promise<string> {
  const crypto = getWebCrypto();
  const data = new TextEncoder().encode(payload);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return bytesToHex(digest);
}

export async function computeHmacSha256Hex(
  secret: string,
  payload: string
): Promise<string> {
  const crypto = getWebCrypto();
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const signature = await crypto.subtle.sign('HMAC', key, enc.encode(payload));
  return bytesToHex(signature);
}

export function timingSafeEqualHex(a: string, b: string): boolean {
  const left = a.trim().toLowerCase();
  const right = b.trim().toLowerCase();
  if (left.length === 0 || left.length !== right.length) {
    return false;
  }
  let diff = 0;
  for (let i = 0; i < left.length; i += 1) {
    diff |= left.charCodeAt(i) ^ right.charCodeAt(i);
  }
  return diff === 0;
}

export async function verifyWebhookHmacSignature(params: {
  rawBody: string;
  signatureHeader: string | null;
  webhookSecret: string;
}): Promise<boolean> {
  if (!params.signatureHeader || !params.webhookSecret.trim()) {
    return false;
  }

  let candidateHex = params.signatureHeader.trim();
  if (candidateHex.startsWith('sha256=')) {
    candidateHex = candidateHex.slice('sha256='.length);
  }

  const expectedHex = await computeHmacSha256Hex(
    params.webhookSecret,
    params.rawBody
  );
  return timingSafeEqualHex(expectedHex, candidateHex);
}

/**
 * Executes the full server-side / Edge Function webhook verification and
 * idempotent state transition flow matching `public.process_payment_webhook_event`.
 */
export async function processVerifiedWebhookEvent(
  input: IncomingWebhookInput,
  store: WebhookPersistenceStore
): Promise<WebhookProcessResult> {
  const payloadHash = await sha256Hex(input.rawBody);
  const providerPaymentId = input.providerPaymentId ?? null;

  // 1. Idempotent duplicate check before mutation
  if (await store.hasProcessedEvent(input.provider, input.eventId)) {
    await store.recordEventOutcome({
      provider: input.provider,
      eventId: input.eventId,
      eventType: input.eventType,
      orderId: input.orderId,
      providerPaymentId,
      signatureVerified: true,
      payloadSha256: payloadHash,
      processingStatus: 'ignored_duplicate',
    });
    return {
      ok: true,
      processingStatus: 'ignored_duplicate',
      bookingId: null,
      paymentStatus: null,
      bookingStatus: null,
    };
  }

  // 2. Cryptographic HMAC-SHA256 verification
  const signatureValid = await verifyWebhookHmacSignature({
    rawBody: input.rawBody,
    signatureHeader: input.signatureHeader,
    webhookSecret: input.webhookSecret,
  });

  if (!signatureValid) {
    await store.recordEventOutcome({
      provider: input.provider,
      eventId: input.eventId,
      eventType: input.eventType,
      orderId: input.orderId,
      providerPaymentId,
      signatureVerified: false,
      payloadSha256: payloadHash,
      processingStatus: 'rejected_signature',
      errorReason: 'HMAC signature mismatch or missing signature header.',
    });
    return {
      ok: false,
      processingStatus: 'rejected_signature',
      bookingId: null,
      paymentStatus: null,
      bookingStatus: null,
      errorCode: 'INVALID_SIGNATURE',
      errorMessage: 'Webhook signature verification failed.',
    };
  }

  // 3. Look up authoritative payment record
  const payment = await store.findPaymentByOrderId(input.orderId);
  if (!payment) {
    await store.recordEventOutcome({
      provider: input.provider,
      eventId: input.eventId,
      eventType: input.eventType,
      orderId: input.orderId,
      providerPaymentId,
      signatureVerified: true,
      payloadSha256: payloadHash,
      processingStatus: 'failed',
      errorReason: 'Payment order_id not found.',
    });
    return {
      ok: false,
      processingStatus: 'failed',
      bookingId: null,
      paymentStatus: null,
      bookingStatus: null,
      errorCode: 'ORDER_NOT_FOUND',
      errorMessage: 'No payment record matches webhook order_id.',
    };
  }

  // 4. Verify exact amount & currency against server-calculated record
  if (
    input.targetPaymentStatus === 'succeeded' ||
    input.targetPaymentStatus === 'captured' ||
    input.targetPaymentStatus === 'processing'
  ) {
    const expectedAmount = Math.round(payment.amount * 100);
    const actualAmount = Math.round(input.amount * 100);
    if (
      expectedAmount !== actualAmount ||
      payment.currency.toUpperCase() !== input.currency.trim().toUpperCase()
    ) {
      await store.recordEventOutcome({
        provider: input.provider,
        eventId: input.eventId,
        eventType: input.eventType,
        orderId: input.orderId,
        providerPaymentId,
        signatureVerified: true,
        payloadSha256: payloadHash,
        processingStatus: 'rejected_mismatch',
        errorReason: 'Webhook amount or currency mismatch.',
      });
      return {
        ok: false,
        processingStatus: 'rejected_mismatch',
        bookingId: payment.bookingId,
        paymentStatus: payment.status,
        bookingStatus: payment.bookingStatus,
        errorCode: 'AMOUNT_MISMATCH',
        errorMessage: 'Webhook amount or currency does not match payment record.',
      };
    }
  }

  // 5. Never confirm or reactivate a booking that is already cancelled or expired
  if (
    (input.targetPaymentStatus === 'succeeded' ||
      input.targetPaymentStatus === 'captured' ||
      input.targetPaymentStatus === 'processing') &&
    (payment.bookingStatus === 'cancelled' || payment.bookingStatus === 'expired')
  ) {
    await store.recordEventOutcome({
      provider: input.provider,
      eventId: input.eventId,
      eventType: input.eventType,
      orderId: input.orderId,
      providerPaymentId,
      signatureVerified: true,
      payloadSha256: payloadHash,
      processingStatus: 'failed',
      errorReason:
        'Late payment event received for cancelled/expired booking; manual refund review required.',
    });
    return {
      ok: false,
      processingStatus: 'failed',
      bookingId: payment.bookingId,
      paymentStatus: payment.status,
      bookingStatus: payment.bookingStatus,
      errorCode: 'BOOKING_NOT_ACTIVE',
      errorMessage:
        'Booking is already cancelled or expired; payment requires manual reconciliation or refund.',
    };
  }

  // 6. Enforce state machine rules
  if (!isValidPaymentTransition(payment.status, input.targetPaymentStatus)) {
    await store.recordEventOutcome({
      provider: input.provider,
      eventId: input.eventId,
      eventType: input.eventType,
      orderId: input.orderId,
      providerPaymentId,
      signatureVerified: true,
      payloadSha256: payloadHash,
      processingStatus: 'ignored_duplicate',
      errorReason: `Ignored invalid transition from ${payment.status} to ${input.targetPaymentStatus}.`,
    });
    return {
      ok: true,
      processingStatus: 'ignored_duplicate',
      bookingId: payment.bookingId,
      paymentStatus: payment.status,
      bookingStatus: payment.bookingStatus,
    };
  }

  const nextDerived = deriveBookingStateFromPayment(input.targetPaymentStatus);

  await store.applyVerifiedTransition({
    paymentId: payment.paymentId,
    bookingId: payment.bookingId,
    provider: input.provider,
    providerPaymentId,
    previousPaymentStatus: payment.status,
    newPaymentStatus: input.targetPaymentStatus,
    newBookingStatus: nextDerived.bookingStatus,
    newPaymentSubStatus: nextDerived.paymentSubStatus,
    amount: payment.amount,
    currency: payment.currency,
    eventId: input.eventId,
  });

  await store.recordEventOutcome({
    provider: input.provider,
    eventId: input.eventId,
    eventType: input.eventType,
    orderId: input.orderId,
    providerPaymentId,
    signatureVerified: true,
    payloadSha256: payloadHash,
    processingStatus: 'processed',
  });

  return {
    ok: true,
    processingStatus: 'processed',
    bookingId: payment.bookingId,
    paymentStatus: input.targetPaymentStatus,
    bookingStatus: nextDerived.bookingStatus,
  };
}
