-- =============================================================================
-- SPOTZA — Migration 0012: Payment Lifecycle, Webhook Idempotency & Audit Ledger
-- Run AFTER 0011_commission_pricing_and_secure_booking_rpc.sql.
--
-- Security & Payment Guarantees:
-- 1. No booking or payment can ever be marked succeeded/captured from a direct
--    browser call.
-- 2. Webhook events are deduplicated by UNIQUE(provider, event_id) and require
--    verified HMAC signatures before mutating booking or payment state.
-- 3. Monetary amounts and currencies from webhook payloads are compared against
--    the server-computed `payments` record to prevent partial-payment tampering.
-- 4. Full append-only transaction history recorded in `payment_transactions`.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Webhook Event Idempotency Log
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.payment_webhook_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  provider TEXT NOT NULL CHECK (provider IN ('razorpay', 'stripe', 'custom_partner')),
  event_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  order_id TEXT,
  provider_payment_id TEXT,
  signature_verified BOOLEAN NOT NULL DEFAULT FALSE,
  payload_sha256 TEXT NOT NULL,
  processing_status TEXT NOT NULL DEFAULT 'received'
    CHECK (processing_status IN ('received', 'processed', 'ignored_duplicate', 'rejected_signature', 'rejected_mismatch', 'failed')),
  error_reason TEXT,
  raw_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  processed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_payment_webhook_provider_event UNIQUE (provider, event_id)
);

CREATE INDEX IF NOT EXISTS idx_payment_webhook_events_order_id
  ON public.payment_webhook_events (order_id);

CREATE INDEX IF NOT EXISTS idx_payment_webhook_events_status
  ON public.payment_webhook_events (processing_status, created_at DESC);

ALTER TABLE public.payment_webhook_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "payment_webhook_events_admin_only" ON public.payment_webhook_events;
CREATE POLICY "payment_webhook_events_admin_only"
  ON public.payment_webhook_events FOR SELECT
  TO authenticated
  USING (public.is_admin());

-- -----------------------------------------------------------------------------
-- 2. Append-Only Payment Transaction History
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.payment_transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_id UUID NOT NULL REFERENCES public.payments(id) ON DELETE RESTRICT,
  booking_id UUID NOT NULL REFERENCES public.bookings(id) ON DELETE RESTRICT,
  webhook_event_id UUID REFERENCES public.payment_webhook_events(id) ON DELETE SET NULL,
  provider TEXT NOT NULL,
  provider_reference TEXT,
  previous_status TEXT,
  new_status TEXT NOT NULL CHECK (new_status IN (
    'created',
    'pending',
    'processing',
    'authorized',
    'succeeded',
    'captured',
    'failed',
    'expired',
    'refund_pending',
    'refunded'
  )),
  amount NUMERIC(10, 2) NOT NULL CHECK (amount >= 0),
  currency CHAR(3) NOT NULL DEFAULT 'INR' CHECK (currency ~ '^[A-Z]{3}$'),
  notes TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_payment_transactions_payment_id
  ON public.payment_transactions (payment_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_payment_transactions_booking_id
  ON public.payment_transactions (booking_id, created_at DESC);

ALTER TABLE public.payment_transactions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "payment_transactions_select_authorized" ON public.payment_transactions;
CREATE POLICY "payment_transactions_select_authorized"
  ON public.payment_transactions FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.bookings b
      WHERE b.id = booking_id
        AND (b.driver_user_id = auth.uid() OR public.owns_listing(b.listing_id))
    )
    OR public.is_admin()
  );

-- -----------------------------------------------------------------------------
-- 3. Server-Only Webhook State Transition Processor (service_role exclusively)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.process_payment_webhook_event(
  p_provider TEXT,
  p_event_id TEXT,
  p_event_type TEXT,
  p_order_id TEXT,
  p_provider_payment_id TEXT,
  p_target_payment_status TEXT,
  p_amount NUMERIC,
  p_currency CHAR(3),
  p_signature_verified BOOLEAN,
  p_payload_sha256 TEXT,
  p_raw_payload JSONB DEFAULT '{}'::jsonb
)
RETURNS TABLE (
  ok BOOLEAN,
  processing_status TEXT,
  booking_id UUID,
  payment_status TEXT,
  booking_status TEXT,
  error_code TEXT,
  error_message TEXT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_existing_event RECORD;
  v_webhook_id UUID;
  v_payment RECORD;
  v_booking RECORD;
  v_next_booking_status TEXT;
  v_next_payment_sub_status TEXT;
BEGIN
  IF p_provider NOT IN ('razorpay', 'stripe', 'custom_partner') THEN
    RETURN QUERY SELECT FALSE, 'failed'::TEXT, NULL::UUID, NULL::TEXT, NULL::TEXT, 'INVALID_PROVIDER'::TEXT, 'Unsupported payment provider.'::TEXT;
    RETURN;
  END IF;

  -- 1. Check for idempotent replay BEFORE mutating state
  SELECT * INTO v_existing_event
  FROM public.payment_webhook_events
  WHERE provider = p_provider
    AND event_id = p_event_id;

  IF FOUND AND v_existing_event.processing_status = 'processed' THEN
    RETURN QUERY SELECT TRUE, 'ignored_duplicate'::TEXT, NULL::UUID, NULL::TEXT, NULL::TEXT, NULL::TEXT, 'Webhook event already processed.'::TEXT;
    RETURN;
  END IF;

  -- 2. Record / upsert webhook event row
  INSERT INTO public.payment_webhook_events (
    provider,
    event_id,
    event_type,
    order_id,
    provider_payment_id,
    signature_verified,
    payload_sha256,
    processing_status,
    raw_payload
  )
  VALUES (
    p_provider,
    p_event_id,
    p_event_type,
    p_order_id,
    p_provider_payment_id,
    COALESCE(p_signature_verified, FALSE),
    p_payload_sha256,
    CASE WHEN COALESCE(p_signature_verified, FALSE) THEN 'received' ELSE 'rejected_signature' END,
    COALESCE(p_raw_payload, '{}'::jsonb)
  )
  ON CONFLICT (provider, event_id) DO UPDATE
  SET
    signature_verified = EXCLUDED.signature_verified,
    payload_sha256 = EXCLUDED.payload_sha256
  RETURNING id INTO v_webhook_id;

  IF p_signature_verified IS NOT TRUE THEN
    RETURN QUERY SELECT FALSE, 'rejected_signature'::TEXT, NULL::UUID, NULL::TEXT, NULL::TEXT, 'INVALID_SIGNATURE'::TEXT, 'Webhook signature verification failed.'::TEXT;
    RETURN;
  END IF;

  -- 3. Lock payment & linked booking rows
  SELECT * INTO v_payment
  FROM public.payments
  WHERE order_id = p_order_id
  FOR UPDATE;

  IF NOT FOUND THEN
    UPDATE public.payment_webhook_events
    SET processing_status = 'failed', error_reason = 'Order not found'
    WHERE id = v_webhook_id;
    RETURN QUERY SELECT FALSE, 'failed'::TEXT, NULL::UUID, NULL::TEXT, NULL::TEXT, 'ORDER_NOT_FOUND'::TEXT, 'No payment record matches order_id.'::TEXT;
    RETURN;
  END IF;

  SELECT * INTO v_booking
  FROM public.bookings
  WHERE id = v_payment.booking_id
  FOR UPDATE;

  -- 4. Verify amount and currency match server-calculated expectation
  IF p_target_payment_status IN ('succeeded', 'captured', 'processing') THEN
    IF ROUND(COALESCE(p_amount, -1), 2) <> ROUND(v_payment.amount, 2)
       OR UPPER(COALESCE(p_currency, '')) <> UPPER(v_payment.currency) THEN
      UPDATE public.payment_webhook_events
      SET processing_status = 'rejected_mismatch', error_reason = 'Amount or currency mismatch'
      WHERE id = v_webhook_id;

      RETURN QUERY SELECT FALSE, 'rejected_mismatch'::TEXT, v_booking.id, v_payment.status, v_booking.booking_status, 'AMOUNT_MISMATCH'::TEXT, 'Webhook amount or currency does not match payment record.'::TEXT;
      RETURN;
    END IF;
  END IF;

  -- 5. Enforce valid payment state machine transitions
  IF v_payment.status IN ('refunded') OR (v_payment.status IN ('succeeded', 'captured') AND p_target_payment_status IN ('pending', 'processing', 'failed', 'expired')) THEN
    UPDATE public.payment_webhook_events
    SET processing_status = 'ignored_duplicate', processed_at = NOW()
    WHERE id = v_webhook_id;
    RETURN QUERY SELECT TRUE, 'ignored_duplicate'::TEXT, v_booking.id, v_payment.status, v_booking.booking_status, NULL::TEXT, 'Payment already in terminal/higher state.'::TEXT;
    RETURN;
  END IF;

  -- Update payment row
  UPDATE public.payments
  SET
    status = p_target_payment_status,
    payment_id = COALESCE(NULLIF(TRIM(p_provider_payment_id), ''), public.payments.payment_id)
  WHERE id = v_payment.id;

  -- Derive aligned booking & hold states
  IF p_target_payment_status IN ('succeeded', 'captured') THEN
    v_next_booking_status := 'confirmed';
    v_next_payment_sub_status := 'verified';

    UPDATE public.booking_holds
    SET hold_status = 'converted'
    WHERE listing_id = v_booking.listing_id
      AND driver_user_id = v_booking.driver_user_id
      AND hold_status = 'active'
      AND start_datetime = v_booking.start_datetime
      AND end_datetime = v_booking.end_datetime;
  ELSIF p_target_payment_status = 'processing' THEN
    v_next_booking_status := v_booking.booking_status;
    v_next_payment_sub_status := 'processing';
  ELSIF p_target_payment_status = 'failed' THEN
    v_next_booking_status := 'payment_failed';
    v_next_payment_sub_status := 'failed';

    UPDATE public.booking_holds
    SET hold_status = 'released'
    WHERE listing_id = v_booking.listing_id
      AND driver_user_id = v_booking.driver_user_id
      AND hold_status = 'active'
      AND start_datetime = v_booking.start_datetime
      AND end_datetime = v_booking.end_datetime;
  ELSIF p_target_payment_status = 'expired' THEN
    v_next_booking_status := 'expired';
    v_next_payment_sub_status := 'failed';

    UPDATE public.booking_holds
    SET hold_status = 'expired'
    WHERE listing_id = v_booking.listing_id
      AND driver_user_id = v_booking.driver_user_id
      AND hold_status = 'active'
      AND start_datetime = v_booking.start_datetime
      AND end_datetime = v_booking.end_datetime;
  ELSIF p_target_payment_status = 'refund_pending' THEN
    v_next_booking_status := 'cancelled';
    v_next_payment_sub_status := v_booking.payment_sub_status;
  ELSIF p_target_payment_status = 'refunded' THEN
    v_next_booking_status := 'cancelled';
    v_next_payment_sub_status := v_booking.payment_sub_status;
  ELSE
    v_next_booking_status := v_booking.booking_status;
    v_next_payment_sub_status := 'pending';
  END IF;

  UPDATE public.bookings
  SET
    booking_status = v_next_booking_status,
    payment_status = p_target_payment_status,
    payment_sub_status = v_next_payment_sub_status,
    refund_status = CASE
      WHEN p_target_payment_status = 'refund_pending' THEN 'processing'
      WHEN p_target_payment_status = 'refunded' THEN 'completed'
      ELSE refund_status
    END,
    expires_at = CASE
      WHEN v_next_booking_status IN ('confirmed', 'cancelled', 'expired', 'payment_failed') THEN NULL
      ELSE expires_at
    END
  WHERE id = v_booking.id;

  -- Append transaction ledger entry
  INSERT INTO public.payment_transactions (
    payment_id,
    booking_id,
    webhook_event_id,
    provider,
    provider_reference,
    previous_status,
    new_status,
    amount,
    currency,
    notes,
    metadata
  )
  VALUES (
    v_payment.id,
    v_booking.id,
    v_webhook_id,
    p_provider,
    p_provider_payment_id,
    v_payment.status,
    p_target_payment_status,
    v_payment.amount,
    v_payment.currency,
    'Processed via verified webhook ' || p_event_type,
    COALESCE(p_raw_payload, '{}'::jsonb)
  );

  UPDATE public.payment_webhook_events
  SET processing_status = 'processed', processed_at = NOW()
  WHERE id = v_webhook_id;

  RETURN QUERY SELECT
    TRUE,
    'processed'::TEXT,
    v_booking.id,
    p_target_payment_status,
    v_next_booking_status,
    NULL::TEXT,
    NULL::TEXT;
END;
$$;

REVOKE ALL ON FUNCTION public.process_payment_webhook_event(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, NUMERIC, CHAR, BOOLEAN, TEXT, JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.process_payment_webhook_event(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, NUMERIC, CHAR, BOOLEAN, TEXT, JSONB) TO service_role;
