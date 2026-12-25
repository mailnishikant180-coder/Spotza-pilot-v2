import { describe, expect, it } from 'bun:test';
import {
  buildPendingCheckoutDescriptor,
  computeHmacSha256Hex,
  deriveBookingStateFromPayment,
  isValidPaymentTransition,
  processVerifiedWebhookEvent,
  resolvePaymentGatewayMode,
  type StoredPaymentSnapshot,
  type WebhookPersistenceStore,
} from '../src/services';

function createInMemoryWebhookStore(
  initialPayment: StoredPaymentSnapshot
): WebhookPersistenceStore & {
  payment: StoredPaymentSnapshot;
  processedEvents: Set<string>;
  auditLog: Array<{ status: string; amount: number; eventId: string }>;
} {
  const store = {
    payment: { ...initialPayment },
    processedEvents: new Set<string>(),
    auditLog: [] as Array<{ status: string; amount: number; eventId: string }>,
    async hasProcessedEvent(provider: string, eventId: string) {
      return store.processedEvents.has(`${provider}:${eventId}`);
    },
    async recordEventOutcome(entry: {
      provider: string;
      eventId: string;
      processingStatus: string;
    }) {
      if (entry.processingStatus === 'processed') {
        store.processedEvents.add(`${entry.provider}:${entry.eventId}`);
      }
    },
    async findPaymentByOrderId(orderId: string) {
      return store.payment.orderId === orderId ? { ...store.payment } : null;
    },
    async applyVerifiedTransition(update: {
      newPaymentStatus: StoredPaymentSnapshot['status'];
      newBookingStatus: StoredPaymentSnapshot['bookingStatus'];
      newPaymentSubStatus: StoredPaymentSnapshot['paymentSubStatus'];
      amount: number;
      eventId: string;
    }) {
      store.payment.status = update.newPaymentStatus;
      store.payment.bookingStatus = update.newBookingStatus;
      store.payment.paymentSubStatus = update.newPaymentSubStatus;
      store.auditLog.push({
        status: update.newPaymentStatus,
        amount: update.amount,
        eventId: update.eventId,
      });
    },
  };
  return store;
}

describe('SPOTZA Payment Lifecycle & Webhook Security', () => {
  const SECRET = 'test_webhook_secret_do_not_use_in_prod';

  it('defaults unconfigured payment providers to safe awaiting_payment / provider_pending state', () => {
    const gateway = resolvePaymentGatewayMode(undefined);
    expect(gateway.provider).toBe('provider_pending');
    expect(gateway.canInitiateLiveCharge).toBe(false);

    const checkout = buildPendingCheckoutDescriptor({
      bookingId: '11111111-2222-3333-4444-555555555555',
      bookingReference: 'SPT-100200',
      amount: 212.4,
    });
    expect(checkout.bookingStatus).toBe('awaiting_payment');
    expect(checkout.paymentStatus).toBe('pending');
    expect(checkout.paymentSubStatus).toBe('pending');
    expect(checkout.orderId).toBe('pending_11111111222233334444555555555555');
  });

  it('enforces valid payment state machine transitions and derived booking states', () => {
    expect(isValidPaymentTransition('pending', 'captured')).toBe(true);
    expect(isValidPaymentTransition('captured', 'pending')).toBe(false);
    expect(isValidPaymentTransition('refunded', 'captured')).toBe(false);
    expect(isValidPaymentTransition('expired', 'succeeded')).toBe(false);

    expect(deriveBookingStateFromPayment('captured')).toEqual({
      bookingStatus: 'confirmed',
      paymentSubStatus: 'verified',
    });
    expect(deriveBookingStateFromPayment('failed')).toEqual({
      bookingStatus: 'payment_failed',
      paymentSubStatus: 'failed',
    });
  });

  it('processes valid signed webhook once and ignores duplicate replays idempotently', async () => {
    const store = createInMemoryWebhookStore({
      paymentId: 'pay-1',
      bookingId: 'bkg-1',
      orderId: 'order_12345',
      amount: 250,
      currency: 'INR',
      status: 'pending',
      bookingStatus: 'awaiting_payment',
      paymentSubStatus: 'pending',
    });

    const rawBody = JSON.stringify({
      event: 'payment.captured',
      order_id: 'order_12345',
      amount: 250,
    });
    const sig = await computeHmacSha256Hex(SECRET, rawBody);

    const first = await processVerifiedWebhookEvent(
      {
        provider: 'razorpay',
        eventId: 'evt_001',
        eventType: 'payment.captured',
        orderId: 'order_12345',
        providerPaymentId: 'pay_rzp_001',
        targetPaymentStatus: 'captured',
        amount: 250,
        currency: 'INR',
        rawBody,
        signatureHeader: sig,
        webhookSecret: SECRET,
      },
      store
    );

    expect(first.ok).toBe(true);
    expect(first.processingStatus).toBe('processed');
    expect(first.bookingStatus).toBe('confirmed');
    expect(store.auditLog.length).toBe(1);

    // Duplicate replay of same eventId must not mutate or append a second ledger row
    const replay = await processVerifiedWebhookEvent(
      {
        provider: 'razorpay',
        eventId: 'evt_001',
        eventType: 'payment.captured',
        orderId: 'order_12345',
        providerPaymentId: 'pay_rzp_001',
        targetPaymentStatus: 'captured',
        amount: 250,
        currency: 'INR',
        rawBody,
        signatureHeader: sig,
        webhookSecret: SECRET,
      },
      store
    );

    expect(replay.ok).toBe(true);
    expect(replay.processingStatus).toBe('ignored_duplicate');
    expect(store.auditLog.length).toBe(1);
  });

  it('rejects tampered HMAC signatures and partial-payment/currency tampering', async () => {
    const store = createInMemoryWebhookStore({
      paymentId: 'pay-2',
      bookingId: 'bkg-2',
      orderId: 'order_999',
      amount: 500,
      currency: 'INR',
      status: 'pending',
      bookingStatus: 'awaiting_payment',
      paymentSubStatus: 'pending',
    });

    const rawBody = JSON.stringify({ order_id: 'order_999', amount: 500 });
    const badSig = await processVerifiedWebhookEvent(
      {
        provider: 'stripe',
        eventId: 'evt_bad_sig',
        eventType: 'payment_intent.succeeded',
        orderId: 'order_999',
        targetPaymentStatus: 'succeeded',
        amount: 500,
        currency: 'INR',
        rawBody,
        signatureHeader: 'deadbeef'.repeat(8),
        webhookSecret: SECRET,
      },
      store
    );
    expect(badSig.ok).toBe(false);
    expect(badSig.processingStatus).toBe('rejected_signature');
    expect(store.payment.bookingStatus).toBe('awaiting_payment');

    const validSig = await computeHmacSha256Hex(SECRET, rawBody);
    const tamperedAmount = await processVerifiedWebhookEvent(
      {
        provider: 'stripe',
        eventId: 'evt_low_amt',
        eventType: 'payment_intent.succeeded',
        orderId: 'order_999',
        targetPaymentStatus: 'succeeded',
        amount: 10, // tampered partial payment
        currency: 'INR',
        rawBody,
        signatureHeader: validSig,
        webhookSecret: SECRET,
      },
      store
    );
    expect(tamperedAmount.ok).toBe(false);
    expect(tamperedAmount.processingStatus).toBe('rejected_mismatch');
    expect(store.payment.status).toBe('pending');
  });

  it('rejects late capture webhooks when the booking is already expired or cancelled (BOOKING_NOT_ACTIVE)', async () => {
    const store = createInMemoryWebhookStore({
      paymentId: 'pay-3',
      bookingId: 'bkg-3',
      orderId: 'order_expired_booking',
      amount: 320,
      currency: 'INR',
      status: 'pending',
      bookingStatus: 'expired',
      paymentSubStatus: 'pending',
    });

    const rawBody = JSON.stringify({
      event: 'payment.captured',
      order_id: 'order_expired_booking',
      amount: 320,
    });
    const sig = await computeHmacSha256Hex(SECRET, rawBody);

    const lateCapture = await processVerifiedWebhookEvent(
      {
        provider: 'razorpay',
        eventId: 'evt_late_capture',
        eventType: 'payment.captured',
        orderId: 'order_expired_booking',
        providerPaymentId: 'pay_rzp_late',
        targetPaymentStatus: 'captured',
        amount: 320,
        currency: 'INR',
        rawBody,
        signatureHeader: sig,
        webhookSecret: SECRET,
      },
      store
    );

    expect(lateCapture.ok).toBe(false);
    expect(lateCapture.processingStatus).toBe('failed');
    expect(lateCapture.errorCode).toBe('BOOKING_NOT_ACTIVE');
    expect(store.payment.bookingStatus).toBe('expired');
    expect(store.auditLog.length).toBe(0);
  });
});
