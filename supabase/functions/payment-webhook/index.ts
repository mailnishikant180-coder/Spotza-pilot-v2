/**
 * SPOTZA — Supabase Edge Function: Verified Payment Webhook Processor
 * Deploy with: `supabase functions deploy payment-webhook`
 *
 * Uses Web Crypto HMAC-SHA256 verification (`webhookProcessor.ts`) to fail closed
 * on missing secrets or invalid signatures, then executes `process_payment_webhook_event`
 * and assigns single-use 4-digit gate Entry/Exit OTPs upon confirmation.
 */
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import {
  sha256Hex,
  verifyWebhookHmacSignature,
  type SupportedWebhookProvider,
} from '../../../src/services/payments/webhookProcessor.ts';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? '';
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const RAZORPAY_WEBHOOK_SECRET = (Deno.env.get('RAZORPAY_WEBHOOK_SECRET') ?? '').trim();
const STRIPE_WEBHOOK_SECRET = (Deno.env.get('STRIPE_WEBHOOK_SECRET') ?? '').trim();
const CUSTOM_PARTNER_WEBHOOK_SECRET = (
  Deno.env.get('CUSTOM_PARTNER_WEBHOOK_SECRET') ?? ''
).trim();

function jsonResponse(status: number, payload: unknown) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function parseProvider(pathname: string): SupportedWebhookProvider {
  const segment = (pathname.split('/').filter(Boolean).pop() ?? '').toLowerCase();
  if (segment === 'stripe') return 'stripe';
  if (segment === 'razorpay') return 'razorpay';
  return 'custom_partner';
}

function resolveWebhookSecret(provider: SupportedWebhookProvider): string {
  if (provider === 'stripe') return STRIPE_WEBHOOK_SECRET;
  if (provider === 'razorpay') return RAZORPAY_WEBHOOK_SECRET;
  return CUSTOM_PARTNER_WEBHOOK_SECRET;
}

function extractSignatureHeader(
  req: Request,
  provider: SupportedWebhookProvider
): string | null {
  if (provider === 'stripe') return req.headers.get('stripe-signature');
  if (provider === 'razorpay') return req.headers.get('x-razorpay-signature');
  return req.headers.get('x-webhook-signature');
}

Deno.serve(async (req: Request) => {
  if (req.method !== 'POST') {
    return jsonResponse(405, { ok: false, error: 'Method not allowed' });
  }

  if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
    return jsonResponse(503, {
      ok: false,
      error: 'Supabase service configuration is missing for webhook verification.',
    });
  }

  const provider = parseProvider(new URL(req.url).pathname);
  const webhookSecret = resolveWebhookSecret(provider);
  if (!webhookSecret) {
    return jsonResponse(503, {
      ok: false,
      error: `Webhook secret for ${provider} is not configured.`,
    });
  }

  const rawBody = await req.text();
  const signatureHeader = extractSignatureHeader(req, provider);
  const signatureValid = await verifyWebhookHmacSignature({
    rawBody,
    signatureHeader,
    webhookSecret,
  });

  if (!signatureValid) {
    return jsonResponse(401, {
      ok: false,
      error: 'INVALID_SIGNATURE',
      message: 'Webhook HMAC signature verification failed.',
    });
  }

  let payload: Record<string, unknown>;
  try {
    payload = JSON.parse(rawBody) as Record<string, unknown>;
  } catch {
    return jsonResponse(400, { ok: false, error: 'Invalid JSON webhook payload.' });
  }

  const payloadSha256 = await sha256Hex(rawBody);
  const eventId = String(payload.id ?? payload.event_id ?? '');
  const eventType = String(payload.event ?? payload.type ?? 'payment.event');

  const paymentEntity = (
    (payload.payload as Record<string, unknown> | undefined)?.payment as
      | Record<string, unknown>
      | undefined
  )?.entity as Record<string, unknown> | undefined;
  const stripeObj = (payload.data as Record<string, unknown> | undefined)?.object as
    | Record<string, unknown>
    | undefined;
  const stripeMeta = stripeObj?.metadata as Record<string, unknown> | undefined;

  const orderId = String(
    payload.order_id ?? stripeMeta?.order_id ?? paymentEntity?.order_id ?? ''
  ).trim();
  const providerPaymentId = String(
    payload.payment_id ?? stripeObj?.id ?? paymentEntity?.id ?? ''
  ).trim() || null;

  if (!eventId || !orderId) {
    return jsonResponse(400, {
      ok: false,
      error: 'Webhook payload missing required eventId or orderId.',
    });
  }

  const rawAmount = Number(
    payload.amount ?? stripeObj?.amount ?? paymentEntity?.amount ?? 0
  );
  const amount = provider === 'custom_partner' ? rawAmount : rawAmount / 100;
  const currency = String(
    payload.currency ?? stripeObj?.currency ?? paymentEntity?.currency ?? 'INR'
  ).toUpperCase();

  const lowerType = eventType.toLowerCase();
  const targetPaymentStatus =
    lowerType.includes('captured') || lowerType.includes('succeeded')
      ? 'captured'
      : lowerType.includes('failed')
        ? 'failed'
        : lowerType.includes('expired')
          ? 'expired'
          : 'processing';

  const supabaseAdmin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data, error } = await supabaseAdmin.rpc('process_payment_webhook_event', {
    p_provider: provider,
    p_event_id: eventId,
    p_event_type: eventType,
    p_order_id: orderId,
    p_provider_payment_id: providerPaymentId,
    p_target_payment_status: targetPaymentStatus,
    p_amount: amount,
    p_currency: currency,
    p_signature_verified: true,
    p_payload_sha256: payloadSha256,
    p_raw_payload: payload,
  });

  if (error) {
    return jsonResponse(500, { ok: false, error: error.message });
  }

  const result = (data as Array<Record<string, unknown>> | null)?.[0];
  if (!result || result.ok !== true) {
    return jsonResponse(400, {
      ok: false,
      error: String(result?.error_message ?? 'Webhook state transition rejected.'),
    });
  }

  if (result.booking_id && targetPaymentStatus === 'captured') {
    await supabaseAdmin.rpc('assign_booking_gate_otps', {
      p_booking_id: String(result.booking_id),
    });
  }

  return jsonResponse(200, {
    ok: true,
    received: true,
    processingStatus: result.processing_status,
    bookingId: result.booking_id ?? null,
  });
});
