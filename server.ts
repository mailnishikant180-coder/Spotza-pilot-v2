import 'dotenv/config';
import { createClient } from '@supabase/supabase-js';
import express, { type Request, type Response } from 'express';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  authenticateAdminActor,
  bootstrapPrincipalAdmin,
  getAdminAuditLogs,
  getAdminDirectory,
  provisionAdminAccount,
  updateAdminPermissions,
  updateAdminStatus,
} from './server/adminIamCore.ts';
import {
  extractVerifiedJwtMfaClaims,
  generateAdminRecoveryCodes,
  resolveAdminMfaRequired,
  verifyRecoveryCodeHash,
} from './server/adminMfa.ts';
import {
  buildExternalAnchorPayload,
  buildSanitizedAuthEvent,
  deliverExternalAuditAnchor,
} from './server/authEventLogger.ts';
import {
  buildDualInterfaceSettlementSummary,
  generateServerOrderId,
  validateCashSettlementAmount,
  verifyGatewayCallbackSignature,
} from './server/exitBilling.ts';
import {
  evaluateOperatorOtpAuthorization,
  GATE_OTP_LOCKOUT_MS,
  GATE_OTP_MAX_ATTEMPTS,
  GATE_OTP_REISSUE_LIMIT,
  issueGateOtpPair,
  issueSignedQrToken,
  verifyGateOtpAgainstRecord,
  verifySignedQrToken,
  type GatePurpose,
  type StoredGateOtpVerifier,
} from './server/gateOtpSecurity.ts';
import { logger, resolveRequestId } from './server/logger.ts';
import {
  generateMachineCredential,
  validateMachineScopes,
  verifyMachineAccess,
  type MachineIdentityRecord,
  type MachineIdentityType,
} from './server/machineIdentity.ts';
import {
  createApiCorsMiddleware,
  createEndpointRateLimiters,
  createRequestTimeoutMiddleware,
  createSecurityHeadersMiddleware,
  extractSafeClientIp,
  resolveAllowedOrigins,
  resolveRequestTimeoutMs,
  resolveTrustProxyConfig,
  sendSafeServerError,
  validateServerStartupEnv,
} from './server/securityMiddleware.ts';
import { createSupabaseAdminIamStore } from './server/supabaseAdminStore.ts';
import {
  sha256Hex,
  verifyWebhookHmacSignature,
  type SupportedWebhookProvider,
} from './src/services/payments/webhookProcessor.ts';
import type { Database } from './src/types/database.ts';

function createServerSupabaseClient() {
  const url =
    process.env.SUPABASE_URL?.trim() ||
    process.env.VITE_SUPABASE_URL?.trim() ||
    '';
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() || '';

  if (!url || !serviceKey) {
    return null;
  }

  return createClient<Database>(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

function resolveServerSupabaseStore() {
  const supabaseAdmin = createServerSupabaseClient();
  if (!supabaseAdmin) return null;
  return createSupabaseAdminIamStore(supabaseAdmin as never);
}

function getServerIamEnv() {
  return {
    principalAdminEmail:
      process.env.SPOTZA_PRINCIPAL_ADMIN_EMAIL?.trim() || null,
    bootstrapSecret: process.env.SPOTZA_BOOTSTRAP_SECRET?.trim() || null,
  };
}

function extractBearerToken(req: Request): string {
  const auth = req.get('authorization') ?? '';
  return auth.startsWith('Bearer ') ? auth.slice('Bearer '.length).trim() : '';
}

function extractRequestContext(req: Request): Record<string, unknown> {
  return {
    method: req.method,
    path: req.path,
    userAgent: req.get('user-agent') ?? 'unknown',
    clientIp: extractSafeClientIp(req),
  };
}

function sendNotConfigured(res: Response) {
  res.status(503).json({
    ok: false,
    error: {
      code: 'SERVER_SUPABASE_NOT_CONFIGURED',
      message:
        'Server-side SUPABASE_SERVICE_ROLE_KEY and Supabase URL must be configured to execute this operation.',
    },
  });
}

async function resolveAuthenticatedActiveUser(
  supabaseAdmin: ReturnType<typeof createServerSupabaseClient>,
  req: Request
) {
  if (!supabaseAdmin) return null;
  const token = extractBearerToken(req);
  if (!token) return null;
  const { data, error } = await supabaseAdmin.auth.getUser(token);
  if (error || !data.user) return null;

  const { data: profile } = await supabaseAdmin
    .from('profiles')
    .select('id, email, account_status')
    .eq('id', data.user.id)
    .maybeSingle();

  const status = profile?.account_status ?? 'active';
  if (status === 'suspended' || status === 'deactivated') {
    return { user: data.user, token, suspended: true as const };
  }
  return { user: data.user, token, suspended: false as const };
}

async function logSanitizedAuthEvent(
  supabaseAdmin: NonNullable<ReturnType<typeof createServerSupabaseClient>>,
  input: Parameters<typeof buildSanitizedAuthEvent>[0]
) {
  try {
    const sanitized = buildSanitizedAuthEvent(input);
    await (supabaseAdmin as never as {
      from: (t: string) => { insert: (v: Record<string, unknown>) => Promise<{ error: unknown }> };
    })
      .from('auth_event_logs')
      .insert(sanitized as unknown as Record<string, unknown>);
  } catch {
    logger.warn('Failed to persist auth event log', { eventType: input.eventType });
  }
}

async function logMachineAuditEvent(
  supabaseAdmin: NonNullable<ReturnType<typeof createServerSupabaseClient>>,
  entry: {
    machineIdentityId?: string | null;
    clientId: string;
    facilityId?: string | null;
    action: string;
    scopeUsed?: string | null;
    outcome: 'success' | 'denied' | 'error';
    clientIp?: string | null;
    details?: Record<string, unknown>;
  }
) {
  try {
    const sanitized = buildSanitizedAuthEvent({
      eventType: entry.action,
      outcome: entry.outcome === 'error' ? 'failure' : entry.outcome === 'denied' ? 'blocked' : 'success',
      clientIp: entry.clientIp,
      metadata: entry.details ?? {},
    });
    await (supabaseAdmin as never as {
      from: (t: string) => { insert: (v: Record<string, unknown>) => Promise<{ error: unknown }> };
    })
      .from('machine_integration_audit_logs')
      .insert({
        machine_identity_id: entry.machineIdentityId ?? null,
        client_id: entry.clientId.slice(0, 120),
        facility_id: entry.facilityId ?? null,
        action: entry.action.slice(0, 80),
        scope_used: entry.scopeUsed ?? null,
        outcome: entry.outcome,
        ip_hash: sanitized.ip_hash,
        details: sanitized.metadata,
      });
  } catch {
    logger.warn('Failed to persist machine audit log', { action: entry.action });
  }
}

async function isAuthorizedFacilityStaffOrOwner(
  supabaseAdmin: NonNullable<ReturnType<typeof createServerSupabaseClient>>,
  userId: string,
  listingId: string
): Promise<boolean> {
  const { data: listing } = await supabaseAdmin
    .from('parking_listings')
    .select('owner_user_id')
    .eq('id', listingId)
    .maybeSingle();
  if (listing?.owner_user_id === userId) {
    return true;
  }

  const { data: staff } = await supabaseAdmin
    .from('operator_staff_memberships')
    .select('id, operator_staff_facility_permissions!inner(listing_id, permissions)')
    .eq('staff_user_id', userId)
    .eq('status', 'active')
    .limit(10);

  return Boolean(
    staff?.some((m: Record<string, unknown>) => {
      const perms = (m.operator_staff_facility_permissions ?? []) as Array<{
        listing_id: string;
        permissions: string[];
      }>;
      return perms.some(
        (p) => p.listing_id === listingId && p.permissions.includes('manage_bookings')
      );
    })
  );
}

async function isAuthorizedFacilityViewer(
  supabaseAdmin: NonNullable<ReturnType<typeof createServerSupabaseClient>>,
  userId: string,
  listingId: string
): Promise<boolean> {
  const { data: listing } = await supabaseAdmin
    .from('parking_listings')
    .select('owner_user_id')
    .eq('id', listingId)
    .maybeSingle();
  if (listing?.owner_user_id === userId) {
    return true;
  }

  const { data: staff } = await supabaseAdmin
    .from('operator_staff_memberships')
    .select('id, operator_staff_facility_permissions!inner(listing_id, permissions)')
    .eq('staff_user_id', userId)
    .eq('status', 'active')
    .limit(10);

  return Boolean(
    staff?.some((m: Record<string, unknown>) => {
      const perms = (m.operator_staff_facility_permissions ?? []) as Array<{
        listing_id: string;
        permissions: string[];
      }>;
      return perms.some(
        (p) =>
          p.listing_id === listingId &&
          (p.permissions.includes('manage_bookings') ||
            p.permissions.includes('view_bookings') ||
            p.permissions.includes('view_performance'))
      );
    })
  );
}

async function isFacilityOwner(
  supabaseAdmin: NonNullable<ReturnType<typeof createServerSupabaseClient>>,
  userId: string,
  listingId: string
): Promise<boolean> {
  const { data: listing } = await supabaseAdmin
    .from('parking_listings')
    .select('owner_user_id')
    .eq('id', listingId)
    .maybeSingle();
  return listing?.owner_user_id === userId;
}

const EXIT_SETTLEMENT_BOOKING_COLUMNS =
  'id, booking_reference, driver_user_id, listing_id, booking_status, billing_mode, exit_settlement_status, payment_method, payment_status, payment_sub_status, cash_payment_status, currency, base_amount, ev_charging_amount, service_fee_amount, tax_amount, total_amount, extra_time_charge, chargeable_overtime_minutes, amount_already_paid, final_parking_amount, amount_due, exit_verified_at, exit_settled_at, exit_settlement_reference, exit_settlement_method';

async function fetchExitSettlementSummarySafe(
  supabaseAdmin: NonNullable<ReturnType<typeof createServerSupabaseClient>>,
  bookingId: string
) {
  const { data } = await (supabaseAdmin as never as {
    from: (t: string) => {
      select: (c: string) => {
        eq: (k: string, v: string) => {
          maybeSingle: () => Promise<{ data: Record<string, unknown> | null }>;
        };
      };
    };
  })
    .from('bookings')
    .select(EXIT_SETTLEMENT_BOOKING_COLUMNS)
    .eq('id', bookingId)
    .maybeSingle();
  return data ? buildDualInterfaceSettlementSummary(data) : null;
}

async function persistGateOtpPair(
  supabaseAdmin: NonNullable<ReturnType<typeof createServerSupabaseClient>>,
  booking: {
    id: string;
    listing_id?: string | null;
    start_datetime?: string | null;
    end_datetime?: string | null;
  },
  isReissue = false
) {
  const issued = issueGateOtpPair({
    bookingId: booking.id,
    facilityId: booking.listing_id ?? null,
    entryWindowEndIso: booking.end_datetime ?? booking.start_datetime ?? null,
    exitWindowEndIso: booking.end_datetime ?? null,
  });

  const { data, error } = await (supabaseAdmin as never as {
    rpc: (
      fn: string,
      args: Record<string, unknown>
    ) => Promise<{ data: Array<Record<string, unknown>> | null; error: { message: string } | null }>;
  }).rpc('upsert_gate_otp_atomic', {
    p_booking_id: booking.id,
    p_facility_id: booking.listing_id ?? null,
    p_entry_otp_hmac: issued.entryOtpHmac,
    p_exit_otp_hmac: issued.exitOtpHmac,
    p_entry_salt: issued.entrySalt,
    p_exit_salt: issued.exitSalt,
    p_key_version: issued.keyVersion,
    p_entry_expires_at: issued.entryExpiresAt,
    p_exit_expires_at: issued.exitExpiresAt,
    p_qr_entry_jti: issued.qrEntryJti,
    p_qr_exit_jti: issued.qrExitJti,
    p_is_reissue: isReissue,
    p_max_reissues: GATE_OTP_REISSUE_LIMIT,
  });

  if (error) {
    return { ok: false as const, errorCode: 'OTP_PERSIST_FAILED', errorMessage: 'Unable to store gate credentials.' };
  }

  const row = (data ?? [])[0];
  if (!row || !row.ok) {
    return {
      ok: false as const,
      errorCode: String(row?.error_code ?? 'OTP_ISSUE_REJECTED'),
      errorMessage: String(row?.error_message ?? 'Gate OTP operation rejected.'),
    };
  }

  return {
    ok: true as const,
    issued,
    reissueCount: Number(row.reissue_count ?? 0),
  };
}

async function startServer() {
  const envCheck = validateServerStartupEnv();
  for (const warning of envCheck.warnings) {
    logger.warn('Startup configuration warning', { warning });
  }
  const strictStartup = (process.env.SPOTZA_STRICT_STARTUP || '').trim().toLowerCase() === 'true';
  if (!envCheck.ok) {
    for (const errMsg of envCheck.errors) {
      logger.error('Startup configuration error', { error: errMsg });
    }
    if (strictStartup) {
      throw new Error(`Invalid production configuration: ${envCheck.errors.join(' | ')}`);
    }
    logger.warn('Starting in fail-closed unconfigured mode: all protected API routes return 503 until required production secrets are configured.', {
      errorCount: envCheck.errors.length,
    });
  }

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', resolveTrustProxyConfig());

  const requestTimeoutMs = resolveRequestTimeoutMs();
  app.use((req, res, next) => {
    const requestId = resolveRequestId(req);
    (req as Request & { requestId?: string }).requestId = requestId;
    res.setHeader('X-Spotza-Request-Id', requestId);
    const startedAt = Date.now();
    res.on('finish', () => {
      if (req.path.startsWith('/api')) {
        logger.info('api_request', {
          requestId,
          method: req.method,
          path: req.path,
          status: res.statusCode,
          durationMs: Date.now() - startedAt,
        });
      }
    });
    next();
  });

  app.use(createSecurityHeadersMiddleware());
  app.use('/api', createRequestTimeoutMiddleware(requestTimeoutMs));
  app.use('/api', createApiCorsMiddleware(resolveAllowedOrigins()));
  app.use(
    express.json({
      limit: '1mb',
      verify: (req, _res, buf) => {
        (req as Request & { rawBody?: string }).rawBody = buf.toString('utf8');
      },
    })
  );

  const limiters = createEndpointRateLimiters();
  const requireAdminMfa = resolveAdminMfaRequired();

  app.get('/api/health', (_req, res) => {
    const store = resolveServerSupabaseStore();
    const envCfg = getServerIamEnv();
    res.json({
      ok: true,
      productionConfigValid: envCheck.ok,
      serverIamReady: envCheck.ok && Boolean(store),
      bootstrapConfigured: Boolean(envCfg.principalAdminEmail),
      adminMfaEnforced: requireAdminMfa,
      webhookProvidersConfigured: {
        razorpay: Boolean(process.env.RAZORPAY_WEBHOOK_SECRET?.trim()),
        stripe: Boolean(process.env.STRIPE_WEBHOOK_SECRET?.trim()),
        custom_partner: Boolean(process.env.CUSTOM_PARTNER_WEBHOOK_SECRET?.trim()),
      },
    });
  });

  app.get('/api/ready', async (_req, res) => {
    if (!envCheck.ok) {
      return res.status(503).json({
        ok: false,
        ready: false,
        reason: 'PRODUCTION_CONFIG_INCOMPLETE',
      });
    }
    const supabaseAdmin = createServerSupabaseClient();
    if (!supabaseAdmin) {
      return res.status(503).json({
        ok: false,
        ready: false,
        reason: 'SERVER_SUPABASE_NOT_CONFIGURED',
      });
    }
    try {
      const { error } = await supabaseAdmin
        .from('admin_bootstrap_state')
        .select('id')
        .limit(1);
      if (error) {
        return res.status(503).json({
          ok: false,
          ready: false,
          reason: 'DATABASE_UNREACHABLE',
        });
      }
      return res.json({
        ok: true,
        ready: true,
        adminMfaEnforced: requireAdminMfa,
        externalAnchorConfigured: Boolean(process.env.SPOTZA_AUDIT_ANCHOR_WEBHOOK_URL?.trim()),
      });
    } catch {
      return res.status(503).json({
        ok: false,
        ready: false,
        reason: 'READINESS_CHECK_FAILED',
      });
    }
  });

  if (!envCheck.ok) {
    app.use('/api', (_req, res) => {
      res.status(503).json({
        ok: false,
        error: {
          code: 'PRODUCTION_CONFIG_INCOMPLETE',
          message: 'Server production configuration is incomplete. Configure required environment variables to enable API operations.',
        },
      });
    });
  }

  // ---------------------------------------------------------------------------
  // AUTHENTICATION EVENT LOGGING (sanitized, zero secrets)
  // ---------------------------------------------------------------------------
  app.post('/api/auth/events', limiters.authEvents, async (req, res) => {
    try {
      const supabaseAdmin = createServerSupabaseClient();
      if (!supabaseAdmin) return sendNotConfigured(res);

      const authCtx = await resolveAuthenticatedActiveUser(supabaseAdmin, req);
      if (!authCtx) {
        return res.status(401).json({ ok: false, error: { code: 'UNAUTHORIZED', message: 'Authentication required.' } });
      }

      const eventType = String(req.body?.eventType ?? '').trim();
      const allowedTypes = new Set([
        'login_success',
        'logout',
        'mfa_enrolled',
        'mfa_verified',
        'mfa_removed',
        'password_recovery_requested',
      ]);
      if (!allowedTypes.has(eventType)) {
        return res.status(400).json({ ok: false, error: { code: 'INVALID_EVENT_TYPE', message: 'Unsupported event type.' } });
      }

      const sanitized = buildSanitizedAuthEvent({
        eventType,
        outcome: req.body?.outcome === 'failure' ? 'failure' : 'success',
        actorUserId: authCtx.user.id,
        actorEmail: authCtx.user.email ?? null,
        clientIp: extractSafeClientIp(req),
        userAgent: req.get('user-agent') ?? null,
        reasonCode: typeof req.body?.reasonCode === 'string' ? req.body.reasonCode : null,
        metadata: typeof req.body?.metadata === 'object' && req.body.metadata ? req.body.metadata : {},
      });

      await (supabaseAdmin as never as {
        from: (t: string) => { insert: (v: Record<string, unknown>) => Promise<{ error: unknown }> };
      })
        .from('auth_event_logs')
        .insert(sanitized as unknown as Record<string, unknown>);

      return res.json({ ok: true });
    } catch {
      return sendSafeServerError(res);
    }
  });

  // ---------------------------------------------------------------------------
  // PAYMENT WEBHOOKS (signed, idempotent, generous burst limiter)
  // ---------------------------------------------------------------------------
  app.post('/api/webhooks/payment/:provider', limiters.paymentWebhook, async (req, res) => {
    try {
      const providerParam = String(req.params.provider || '').toLowerCase();
      if (
        providerParam !== 'razorpay' &&
        providerParam !== 'stripe' &&
        providerParam !== 'custom_partner'
      ) {
        return res.status(400).json({ ok: false, error: 'Unsupported payment webhook provider.' });
      }
      const provider: SupportedWebhookProvider = providerParam;
      const secret =
        provider === 'stripe'
          ? (process.env.STRIPE_WEBHOOK_SECRET ?? '').trim()
          : provider === 'razorpay'
            ? (process.env.RAZORPAY_WEBHOOK_SECRET ?? '').trim()
            : (process.env.CUSTOM_PARTNER_WEBHOOK_SECRET ?? '').trim();

      if (!secret) {
        return res.status(503).json({
          ok: false,
          error: `Webhook secret for ${provider} is not configured on this server.`,
        });
      }

      const supabaseAdmin = createServerSupabaseClient();
      if (!supabaseAdmin) {
        return sendNotConfigured(res);
      }

      const rawBody =
        (req as Request & { rawBody?: string }).rawBody ?? JSON.stringify(req.body ?? {});
      const signatureHeader =
        provider === 'stripe'
          ? req.get('stripe-signature') ?? null
          : provider === 'razorpay'
            ? req.get('x-razorpay-signature') ?? null
            : req.get('x-webhook-signature') ?? null;

      const signatureValid = await verifyWebhookHmacSignature({
        rawBody,
        signatureHeader,
        webhookSecret: secret,
      });

      if (!signatureValid) {
        return res.status(401).json({
          ok: false,
          error: 'INVALID_SIGNATURE',
          message: 'Webhook HMAC signature verification failed.',
        });
      }

      const payload = (req.body ?? {}) as Record<string, unknown>;
      const paymentEntity = (
        (payload.payload as Record<string, unknown> | undefined)?.payment as
          | Record<string, unknown>
          | undefined
      )?.entity as Record<string, unknown> | undefined;
      const stripeObj = (payload.data as Record<string, unknown> | undefined)?.object as
        | Record<string, unknown>
        | undefined;
      const stripeMeta = stripeObj?.metadata as Record<string, unknown> | undefined;

      const eventId = String(payload.id ?? payload.event_id ?? '').trim();
      const eventType = String(payload.event ?? payload.type ?? 'payment.event');
      const orderId = String(
        payload.order_id ?? stripeMeta?.order_id ?? paymentEntity?.order_id ?? ''
      ).trim();
      const providerPaymentId =
        String(payload.payment_id ?? stripeObj?.id ?? paymentEntity?.id ?? '').trim() || null;

      if (!eventId || !orderId) {
        return res.status(400).json({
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

      const payloadSha256 = await sha256Hex(rawBody);

      // Route exit-balance / overtime orders through dedicated settlement RPC
      const { data: payLookup } = await (supabaseAdmin as never as {
        from: (t: string) => {
          select: (c: string) => { eq: (k: string, v: string) => { maybeSingle: () => Promise<{ data: { payment_purpose?: string } | null }> } };
        };
      })
        .from('payments')
        .select('payment_purpose')
        .eq('order_id', orderId)
        .maybeSingle();

      if (payLookup?.payment_purpose === 'exit_balance' || payLookup?.payment_purpose === 'overtime') {
        const { data: exitData, error: exitErr } = await (supabaseAdmin as never as {
          rpc: (fn: string, args: Record<string, unknown>) => Promise<{ data: Array<Record<string, unknown>> | null; error: { message: string } | null }>;
        }).rpc('settle_exit_online_payment_atomic', {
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

        if (exitErr) {
          return sendSafeServerError(res, 500, 'EXIT_WEBHOOK_PROCESSING_FAILED');
        }
        const exitResult = (exitData ?? [])[0];
        if (!exitResult || !exitResult.ok) {
          return res.status(400).json({
            ok: false,
            error: String(exitResult?.error_message || 'Exit payment callback rejected.'),
          });
        }
        return res.json({
          ok: true,
          received: true,
          processingStatus: String(exitResult.processing_status ?? 'processed'),
          bookingId: exitResult.booking_id ?? null,
          exitSettlementStatus: exitResult.exit_settlement_status ?? null,
          amountDue: Number(exitResult.amount_due ?? 0),
        });
      }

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
        return sendSafeServerError(res, 500, 'WEBHOOK_PROCESSING_FAILED');
      }

      const result = (data ?? [])[0];
      if (!result || !result.ok) {
        return res.status(400).json({
          ok: false,
          error: result?.error_message || 'Webhook state transition rejected.',
        });
      }

      if (result.booking_id && targetPaymentStatus === 'captured') {
        const { data: bookingRow } = await supabaseAdmin
          .from('bookings')
          .select('id, listing_id, start_datetime, end_datetime')
          .eq('id', result.booking_id)
          .maybeSingle();
        if (bookingRow) {
          await persistGateOtpPair(supabaseAdmin, bookingRow, false);
        }
      }

      return res.json({
        ok: true,
        received: true,
        processingStatus: result.processing_status,
        bookingId: result.booking_id ?? null,
      });
    } catch {
      return sendSafeServerError(res, 500, 'WEBHOOK_ERROR');
    }
  });

  // ---------------------------------------------------------------------------
  // SECURE GATE OTP & SIGNED QR WORKFLOW (CSPRNG + Server-Secret HMAC)
  // ---------------------------------------------------------------------------
  const handleIssueOtp = async (req: Request, res: Response, isReissue: boolean) => {
    try {
      const supabaseAdmin = createServerSupabaseClient();
      if (!supabaseAdmin) return sendNotConfigured(res);

      const authCtx = await resolveAuthenticatedActiveUser(supabaseAdmin, req);
      if (!authCtx) {
        return res.status(401).json({ ok: false, error: { code: 'UNAUTHORIZED', message: 'Sign in required.' } });
      }
      if (authCtx.suspended) {
        return res.status(403).json({ ok: false, error: { code: 'ACCOUNT_SUSPENDED', message: 'Account is suspended.' } });
      }

      const bookingId = String(req.body?.bookingId ?? '').trim();
      if (!bookingId) {
        return res.status(400).json({ ok: false, error: { code: 'INVALID_BOOKING_ID', message: 'bookingId is required.' } });
      }

      const { data: booking } = await supabaseAdmin
        .from('bookings')
        .select('id, driver_user_id, listing_id, booking_status, start_datetime, end_datetime')
        .eq('id', bookingId)
        .maybeSingle();

      if (!booking) {
        return res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Booking not found.' } });
      }
      // Strictly driver-only: facility staff/operators/admins must NEVER receive plaintext OTPs
      if (booking.driver_user_id !== authCtx.user.id) {
        return res.status(403).json({
          ok: false,
          error: { code: 'FORBIDDEN', message: 'Only the booking driver may issue or reissue gate OTPs.' },
        });
      }
      if (booking.booking_status !== 'confirmed' && booking.booking_status !== 'active') {
        return res.status(409).json({
          ok: false,
          error: { code: 'INVALID_BOOKING_STATE', message: 'Gate OTPs are only active for confirmed or active bookings.' },
        });
      }

      const persisted = await persistGateOtpPair(supabaseAdmin, booking, isReissue);
      if (!persisted.ok) {
        const statusCode =
          persisted.errorCode === 'REISSUE_LIMIT_REACHED'
            ? 429
            : persisted.errorCode === 'OTP_LOCKED'
              ? 423
              : persisted.errorCode === 'ALREADY_ISSUED'
                ? 409
                : persisted.errorCode === 'OTP_NOT_ISSUED'
                  ? 404
                  : 500;
        return res.status(statusCode).json({
          ok: false,
          error: { code: persisted.errorCode, message: persisted.errorMessage },
        });
      }

      await logSanitizedAuthEvent(supabaseAdmin, {
        eventType: isReissue ? 'gate_otp_reissued' : 'gate_otp_issued',
        severity: 'info',
        outcome: 'success',
        actorUserId: authCtx.user.id,
        actorEmail: authCtx.user.email ?? null,
        facilityId: booking.listing_id,
        clientIp: extractSafeClientIp(req),
        userAgent: req.get('user-agent') ?? null,
        reasonCode: isReissue ? 'OTP_REISSUED' : 'OTP_ISSUED',
        metadata: {
          bookingId: booking.id,
          reissueCount: persisted.reissueCount,
          keyVersion: persisted.issued.keyVersion,
        },
      });

      return res.json({
        ok: true,
        data: {
          bookingId: booking.id,
          reissueCount: persisted.reissueCount,
          entryOtp: booking.booking_status === 'confirmed' ? persisted.issued.entryOtp : null,
          exitOtp: persisted.issued.exitOtp,
          entryExpiresAt: persisted.issued.entryExpiresAt,
          exitExpiresAt: persisted.issued.exitExpiresAt,
          qrEntryToken:
            booking.booking_status === 'confirmed'
              ? issueSignedQrToken({
                  bookingId: booking.id,
                  facilityId: booking.listing_id,
                  purpose: 'entry',
                  jti: persisted.issued.qrEntryJti,
                }).token
              : null,
          qrExitToken: issueSignedQrToken({
            bookingId: booking.id,
            facilityId: booking.listing_id,
            purpose: 'exit',
            jti: persisted.issued.qrExitJti,
          }).token,
        },
      });
    } catch {
      return sendSafeServerError(res, 500, 'OTP_ISSUE_ERROR');
    }
  };

  app.post('/api/gate/otp/issue', limiters.gateOtp, (req, res) => void handleIssueOtp(req, res, false));
  app.post('/api/gate/otp/reissue', limiters.gateOtp, (req, res) => void handleIssueOtp(req, res, true));

  const executeAtomicOtpVerification = async (params: {
    supabaseAdmin: NonNullable<ReturnType<typeof createServerSupabaseClient>>;
    bookingId: string;
    bookingReference?: string | null;
    actionType: GatePurpose;
    otp: string;
    actorUserId: string;
    actorEmail?: string | null;
    actorRole?: 'operator_or_owner' | 'driver';
    facilityId: string;
    req: Request;
  }) => {
    const { data: otpRow } = await (params.supabaseAdmin as never as {
      from: (t: string) => {
        select: (c: string) => { eq: (k: string, v: string) => { maybeSingle: () => Promise<{ data: Record<string, unknown> | null }> } };
      };
    })
      .from('booking_gate_otps')
      .select('booking_id, facility_id, entry_otp_hmac, exit_otp_hmac, entry_salt, exit_salt, key_version, entry_expires_at, exit_expires_at, entry_used_at, exit_used_at, attempt_count, locked_until, reissue_count, qr_entry_jti, qr_exit_jti')
      .eq('booking_id', params.bookingId)
      .maybeSingle();

    if (!otpRow) {
      return {
        ok: false as const,
        status: 404,
        code: 'OTP_NOT_ISSUED',
        message: 'No active gate OTP found for this booking.',
      };
    }

    const storedFacilityId = (otpRow.facility_id as string | null) ?? params.facilityId;
    if (storedFacilityId !== params.facilityId) {
      await logSanitizedAuthEvent(params.supabaseAdmin, {
        eventType: 'gate_otp_failed',
        severity: 'warning',
        outcome: 'blocked',
        actorUserId: params.actorUserId,
        actorEmail: params.actorEmail ?? null,
        facilityId: params.facilityId,
        clientIp: extractSafeClientIp(params.req),
        userAgent: params.req.get('user-agent') ?? null,
        reasonCode: 'OTP_FACILITY_MISMATCH',
        metadata: { bookingId: params.bookingId, actionType: params.actionType, actorRole: params.actorRole ?? 'unknown' },
      });
      return {
        ok: false as const,
        status: 403,
        code: 'OTP_FACILITY_MISMATCH',
        message: 'Gate OTP does not match this parking facility.',
      };
    }

    const record: StoredGateOtpVerifier = {
      bookingId: params.bookingId,
      facilityId: storedFacilityId,
      entryOtpHmac: (otpRow.entry_otp_hmac as string | null) ?? null,
      exitOtpHmac: (otpRow.exit_otp_hmac as string | null) ?? null,
      entrySalt: (otpRow.entry_salt as string | null) ?? null,
      exitSalt: (otpRow.exit_salt as string | null) ?? null,
      keyVersion: String(otpRow.key_version ?? 'v1'),
      entryExpiresAt: (otpRow.entry_expires_at as string | null) ?? null,
      exitExpiresAt: (otpRow.exit_expires_at as string | null) ?? null,
      entryUsedAt: (otpRow.entry_used_at as string | null) ?? null,
      exitUsedAt: (otpRow.exit_used_at as string | null) ?? null,
      attemptCount: Number(otpRow.attempt_count ?? 0),
      lockedUntil: (otpRow.locked_until as string | null) ?? null,
      reissueCount: Number(otpRow.reissue_count ?? 0),
      qrEntryJti: (otpRow.qr_entry_jti as string | null) ?? null,
      qrExitJti: (otpRow.qr_exit_jti as string | null) ?? null,
    };

    const expectedHmac =
      params.actionType === 'entry' ? record.entryOtpHmac : record.exitOtpHmac;

    const verdict = verifyGateOtpAgainstRecord({
      record,
      purpose: params.actionType,
      candidateOtp: params.otp,
    });

    if (!verdict.ok) {
      let locked = verdict.errorCode === 'OTP_LOCKED';
      if (verdict.errorCode === 'OTP_MISMATCH') {
        const { data: failRows } = await (params.supabaseAdmin as never as {
          rpc: (
            fn: string,
            args: Record<string, unknown>
          ) => Promise<{ data: Array<{ attempt_count: number; locked_until: string | null; is_locked: boolean }> | null }>;
        }).rpc('record_gate_otp_failure_atomic', {
          p_booking_id: params.bookingId,
          p_max_attempts: GATE_OTP_MAX_ATTEMPTS,
          p_lockout_minutes: Math.round(GATE_OTP_LOCKOUT_MS / 60_000),
        });
        locked = Boolean(failRows?.[0]?.is_locked);
      }

      await logSanitizedAuthEvent(params.supabaseAdmin, {
        eventType: locked ? 'gate_otp_locked' : 'gate_otp_failed',
        severity: locked ? 'warning' : 'info',
        outcome: locked ? 'blocked' : 'failure',
        actorUserId: params.actorUserId,
        actorEmail: params.actorEmail ?? null,
        facilityId: params.facilityId,
        clientIp: extractSafeClientIp(params.req),
        userAgent: params.req.get('user-agent') ?? null,
        reasonCode: locked ? 'OTP_LOCKED' : (verdict.errorCode ?? 'OTP_MISMATCH'),
        metadata: {
          bookingId: params.bookingId,
          actionType: params.actionType,
          actorRole: params.actorRole ?? 'unknown',
        },
      });

      const status =
        locked
          ? 423
          : verdict.errorCode === 'OTP_ALREADY_USED'
            ? 409
            : 400;
      return {
        ok: false as const,
        status,
        code: locked ? 'OTP_LOCKED' : (verdict.errorCode ?? 'OTP_INVALID'),
        message: locked
          ? '5 failed OTP attempts reached. Gate OTP locked for 15 minutes.'
          : (verdict.errorMessage ?? 'Invalid gate OTP.'),
      };
    }

    // Compare-and-swap atomic state transition (Migration 0023)
    const { data: rpcData, error: rpcError } = await (params.supabaseAdmin as never as {
      rpc: (
        fn: string,
        args: Record<string, unknown>
      ) => Promise<{ data: Array<Record<string, unknown>> | null; error: { message: string } | null }>;
    }).rpc('apply_verified_gate_action_cas', {
      p_booking_id: params.bookingId,
      p_facility_id: params.facilityId,
      p_action_type: params.actionType,
      p_expected_hmac: expectedHmac,
      p_expected_key_version: record.keyVersion,
    });

    if (rpcError) {
      return { ok: false as const, status: 500, code: 'GATE_TRANSITION_FAILED', message: 'Gate transition failed.' };
    }

    const transition = (rpcData ?? [])[0];
    if (!transition || !transition.ok) {
      const errCode = String(transition?.error_code ?? 'INVALID_STATE');
      await logSanitizedAuthEvent(params.supabaseAdmin, {
        eventType: errCode === 'OTP_LOCKED' ? 'gate_otp_locked' : 'gate_otp_failed',
        severity: 'warning',
        outcome: 'blocked',
        actorUserId: params.actorUserId,
        actorEmail: params.actorEmail ?? null,
        facilityId: params.facilityId,
        clientIp: extractSafeClientIp(params.req),
        userAgent: params.req.get('user-agent') ?? null,
        reasonCode: errCode,
        metadata: { bookingId: params.bookingId, actionType: params.actionType, actorRole: params.actorRole ?? 'unknown' },
      });
      return {
        ok: false as const,
        status: errCode === 'OTP_LOCKED' ? 423 : errCode === 'OTP_FACILITY_MISMATCH' ? 403 : 409,
        code: errCode,
        message: String(transition?.error_message ?? 'Gate transition rejected.'),
      };
    }

    await logSanitizedAuthEvent(params.supabaseAdmin, {
      eventType: 'gate_otp_verified',
      severity: 'info',
      outcome: 'success',
      actorUserId: params.actorUserId,
      actorEmail: params.actorEmail ?? null,
      facilityId: params.facilityId,
      clientIp: extractSafeClientIp(params.req),
      userAgent: params.req.get('user-agent') ?? null,
      reasonCode: 'OTP_VERIFIED',
      metadata: {
        bookingId: params.bookingId,
        bookingReference: String(transition.booking_reference ?? params.bookingReference ?? ''),
        actionType: params.actionType,
        actorRole: params.actorRole ?? 'unknown',
      },
    });

    const exitSettlement =
      params.actionType === 'exit'
        ? await fetchExitSettlementSummarySafe(params.supabaseAdmin, params.bookingId)
        : null;

    return {
      ok: true as const,
      data: {
        bookingReference: String(transition.booking_reference ?? params.bookingReference ?? ''),
        actionType: params.actionType,
        bookingStatus: String(transition.booking_status ?? ''),
        chargeableOvertimeMinutes: Number(transition.chargeable_overtime_minutes ?? 0),
        extraTimeCharge: Number(transition.extra_time_charge ?? 0),
        verifiedAt: String(transition.verified_at ?? new Date().toISOString()),
        ...(exitSettlement ? { exitSettlement } : {}),
      },
    };
  };

  // Official SPOTZA Driver-to-Operator OTP Verification:
  // Authorized facility owner/staff/operator submits the OTP shared by the driver
  // (never allowed to retrieve stored OTPs or HMAC verifiers). Booking driver may
  // also verify directly when applicable.
  app.post('/api/gate/otp/verify', limiters.gateOtp, async (req, res) => {
    try {
      const supabaseAdmin = createServerSupabaseClient();
      if (!supabaseAdmin) return sendNotConfigured(res);

      const authCtx = await resolveAuthenticatedActiveUser(supabaseAdmin, req);
      if (!authCtx) {
        return res.status(401).json({ ok: false, error: { code: 'UNAUTHORIZED', message: 'Sign in required.' } });
      }
      if (authCtx.suspended) {
        return res.status(403).json({ ok: false, error: { code: 'ACCOUNT_SUSPENDED', message: 'Account is suspended.' } });
      }

      const bookingId = String(req.body?.bookingId ?? '').trim();
      const actionType: GatePurpose | null =
        req.body?.actionType === 'entry'
          ? 'entry'
          : req.body?.actionType === 'exit'
            ? 'exit'
            : null;
      const requestedFacilityId =
        typeof req.body?.facilityId === 'string' && req.body.facilityId.trim()
          ? req.body.facilityId.trim()
          : null;
      const otp = String(req.body?.otp ?? '').trim();

      if (!bookingId || !actionType) {
        return res.status(400).json({ ok: false, error: { code: 'INVALID_REQUEST', message: 'bookingId and actionType (entry|exit) are required.' } });
      }

      const { data: booking } = await supabaseAdmin
        .from('bookings')
        .select('id, booking_reference, driver_user_id, listing_id, booking_status')
        .eq('id', bookingId)
        .maybeSingle();

      if (!booking) {
        return res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Booking not found.' } });
      }

      const isAuthorizedStaffOrOwner =
        booking.driver_user_id === authCtx.user.id
          ? false
          : await isAuthorizedFacilityStaffOrOwner(supabaseAdmin, authCtx.user.id, booking.listing_id);

      const authz = evaluateOperatorOtpAuthorization({
        callerUserId: authCtx.user.id,
        bookingDriverUserId: booking.driver_user_id,
        bookingListingId: booking.listing_id,
        requestedFacilityId,
        isAuthorizedFacilityOwnerOrStaff: isAuthorizedStaffOrOwner,
      });

      if (!authz.ok) {
        await logSanitizedAuthEvent(supabaseAdmin, {
          eventType: 'gate_otp_failed',
          severity: 'warning',
          outcome: 'blocked',
          actorUserId: authCtx.user.id,
          actorEmail: authCtx.user.email ?? null,
          facilityId: booking.listing_id,
          clientIp: extractSafeClientIp(req),
          userAgent: req.get('user-agent') ?? null,
          reasonCode: authz.code,
          metadata: { bookingId, actionType },
        });
        return res.status(403).json({
          ok: false,
          error: { code: authz.code, message: authz.message },
        });
      }

      const result = await executeAtomicOtpVerification({
        supabaseAdmin,
        bookingId,
        bookingReference: booking.booking_reference,
        actionType,
        otp,
        actorUserId: authCtx.user.id,
        actorEmail: authCtx.user.email,
        actorRole: authz.actorRole,
        facilityId: booking.listing_id,
        req,
      });

      if (!result.ok) {
        return res.status(result.status).json({
          ok: false,
          error: { code: result.code, message: result.message },
        });
      }

      return res.json({ ok: true, data: result.data });
    } catch {
      return sendSafeServerError(res, 500, 'OTP_VERIFY_ERROR');
    }
  });

  // ---------------------------------------------------------------------------
  // DRIVER-PRIVATE GATE VERIFICATION CHALLENGES (Staff polls outcome, never OTP)
  // ---------------------------------------------------------------------------
  app.post('/api/gate/challenges', limiters.gateOtp, async (req, res) => {
    try {
      const supabaseAdmin = createServerSupabaseClient();
      if (!supabaseAdmin) return sendNotConfigured(res);

      const authCtx = await resolveAuthenticatedActiveUser(supabaseAdmin, req);
      if (!authCtx) {
        return res.status(401).json({ ok: false, error: { code: 'UNAUTHORIZED', message: 'Sign in required.' } });
      }
      if (authCtx.suspended) {
        return res.status(403).json({ ok: false, error: { code: 'ACCOUNT_SUSPENDED', message: 'Account is suspended.' } });
      }

      const bookingId = String(req.body?.bookingId ?? '').trim();
      const actionType: GatePurpose | null =
        req.body?.actionType === 'entry'
          ? 'entry'
          : req.body?.actionType === 'exit'
            ? 'exit'
            : null;
      if (!bookingId || !actionType) {
        return res.status(400).json({ ok: false, error: { code: 'INVALID_REQUEST', message: 'bookingId and actionType (entry|exit) are required.' } });
      }

      const { data: booking } = await supabaseAdmin
        .from('bookings')
        .select('id, driver_user_id, listing_id, booking_status')
        .eq('id', bookingId)
        .maybeSingle();

      if (!booking) {
        return res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Booking not found.' } });
      }

      const allowed = await isAuthorizedFacilityStaffOrOwner(
        supabaseAdmin,
        authCtx.user.id,
        booking.listing_id
      );
      if (!allowed) {
        return res.status(403).json({
          ok: false,
          error: { code: 'FORBIDDEN', message: 'Only authorized facility staff or owners may initiate gate challenges.' },
        });
      }

      const expiresAt = new Date(Date.now() + 5 * 60 * 1000).toISOString();
      const { data: challenge, error } = await (supabaseAdmin as never as {
        from: (t: string) => {
          insert: (v: Record<string, unknown>) => {
            select: (c: string) => { single: () => Promise<{ data: Record<string, unknown> | null; error: unknown }> };
          };
        };
      })
        .from('gate_verification_challenges')
        .insert({
          booking_id: booking.id,
          facility_id: booking.listing_id,
          action_type: actionType,
          initiated_by_user_id: authCtx.user.id,
          driver_user_id: booking.driver_user_id,
          status: 'pending',
          expires_at: expiresAt,
        })
        .select('id, booking_id, facility_id, action_type, status, expires_at, created_at')
        .single();

      if (error || !challenge) {
        return sendSafeServerError(res, 500, 'CHALLENGE_CREATE_FAILED');
      }

      return res.status(201).json({
        ok: true,
        data: {
          challengeId: String(challenge.id),
          bookingId: String(challenge.booking_id),
          facilityId: String(challenge.facility_id),
          actionType: String(challenge.action_type),
          status: String(challenge.status),
          expiresAt: String(challenge.expires_at),
        },
      });
    } catch {
      return sendSafeServerError(res, 500, 'CHALLENGE_CREATE_ERROR');
    }
  });

  app.get('/api/gate/challenges/:id', limiters.gateOtp, async (req, res) => {
    try {
      const supabaseAdmin = createServerSupabaseClient();
      if (!supabaseAdmin) return sendNotConfigured(res);

      const authCtx = await resolveAuthenticatedActiveUser(supabaseAdmin, req);
      if (!authCtx) {
        return res.status(401).json({ ok: false, error: { code: 'UNAUTHORIZED', message: 'Sign in required.' } });
      }
      if (authCtx.suspended) {
        return res.status(403).json({ ok: false, error: { code: 'ACCOUNT_SUSPENDED', message: 'Account is suspended.' } });
      }

      const challengeId = String(req.params.id ?? '').trim();
      const { data: challenge } = await (supabaseAdmin as never as {
        from: (t: string) => {
          select: (c: string) => { eq: (k: string, v: string) => { maybeSingle: () => Promise<{ data: Record<string, unknown> | null }> } };
        };
      })
        .from('gate_verification_challenges')
        .select('id, booking_id, facility_id, action_type, driver_user_id, initiated_by_user_id, status, failure_reason, chargeable_overtime_minutes, extra_time_charge, expires_at, resolved_at')
        .eq('id', challengeId)
        .maybeSingle();

      if (!challenge) {
        return res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Gate challenge not found.' } });
      }

      const facilityId = String(challenge.facility_id);
      const isDriver = challenge.driver_user_id === authCtx.user.id;
      const isInitiator = challenge.initiated_by_user_id === authCtx.user.id;
      const isStaff = isDriver || isInitiator
        ? true
        : await isAuthorizedFacilityStaffOrOwner(supabaseAdmin, authCtx.user.id, facilityId);

      if (!isStaff) {
        return res.status(403).json({ ok: false, error: { code: 'FORBIDDEN', message: 'Not authorized to view this challenge.' } });
      }

      const isExpired =
        challenge.status === 'pending' && Date.parse(String(challenge.expires_at)) <= Date.now();
      return res.json({
        ok: true,
        data: {
          challengeId: String(challenge.id),
          bookingId: String(challenge.booking_id),
          facilityId,
          actionType: String(challenge.action_type),
          status: isExpired ? 'expired' : String(challenge.status),
          failureReason: challenge.failure_reason ? String(challenge.failure_reason) : null,
          chargeableOvertimeMinutes: Number(challenge.chargeable_overtime_minutes ?? 0),
          extraTimeCharge: Number(challenge.extra_time_charge ?? 0),
          expiresAt: String(challenge.expires_at),
          resolvedAt: challenge.resolved_at ? String(challenge.resolved_at) : null,
        },
      });
    } catch {
      return sendSafeServerError(res, 500, 'CHALLENGE_STATUS_ERROR');
    }
  });

  app.post('/api/gate/challenges/:id/verify', limiters.gateOtp, async (req, res) => {
    try {
      const supabaseAdmin = createServerSupabaseClient();
      if (!supabaseAdmin) return sendNotConfigured(res);

      const authCtx = await resolveAuthenticatedActiveUser(supabaseAdmin, req);
      if (!authCtx) {
        return res.status(401).json({ ok: false, error: { code: 'UNAUTHORIZED', message: 'Sign in required.' } });
      }
      if (authCtx.suspended) {
        return res.status(403).json({ ok: false, error: { code: 'ACCOUNT_SUSPENDED', message: 'Account is suspended.' } });
      }

      const challengeId = String(req.params.id ?? '').trim();
      const otp = String(req.body?.otp ?? '').trim();

      const { data: challenge } = await (supabaseAdmin as never as {
        from: (t: string) => {
          select: (c: string) => { eq: (k: string, v: string) => { maybeSingle: () => Promise<{ data: Record<string, unknown> | null }> } };
        };
      })
        .from('gate_verification_challenges')
        .select('id, booking_id, facility_id, action_type, driver_user_id, status, expires_at')
        .eq('id', challengeId)
        .maybeSingle();

      if (!challenge) {
        return res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Gate challenge not found.' } });
      }
      if (challenge.driver_user_id !== authCtx.user.id) {
        return res.status(403).json({ ok: false, error: { code: 'FORBIDDEN', message: 'Only the booking driver can answer this gate challenge.' } });
      }
      if (challenge.status !== 'pending') {
        return res.status(409).json({ ok: false, error: { code: 'CHALLENGE_CLOSED', message: 'Gate challenge is no longer pending.' } });
      }
      if (Date.parse(String(challenge.expires_at)) <= Date.now()) {
        await (supabaseAdmin as never as {
          from: (t: string) => { update: (v: Record<string, unknown>) => { eq: (k: string, v: string) => Promise<unknown> } };
        })
          .from('gate_verification_challenges')
          .update({ status: 'expired', resolved_at: new Date().toISOString() })
          .eq('id', challengeId);
        return res.status(410).json({ ok: false, error: { code: 'CHALLENGE_EXPIRED', message: 'Gate challenge expired.' } });
      }

      const outcome = await executeAtomicOtpVerification({
        supabaseAdmin,
        bookingId: String(challenge.booking_id),
        actionType: String(challenge.action_type) as GatePurpose,
        otp,
        actorUserId: authCtx.user.id,
        actorEmail: authCtx.user.email,
        facilityId: String(challenge.facility_id),
        req,
      });

      const updateBuilder = (supabaseAdmin as never as {
        from: (t: string) => {
          update: (v: Record<string, unknown>) => {
            eq: (k: string, v: string) => { eq: (k2: string, v2: string) => Promise<unknown> };
          };
        };
      })
        .from('gate_verification_challenges');

      if (!outcome.ok) {
        const nextStatus = outcome.code === 'OTP_LOCKED' ? 'locked' : 'rejected';
        await updateBuilder
          .update({
            status: nextStatus === 'locked' ? 'locked' : 'pending',
            failure_reason: outcome.code,
            ...(nextStatus === 'locked' ? { resolved_at: new Date().toISOString() } : {}),
          })
          .eq('id', challengeId)
          .eq('status', 'pending');

        return res.status(outcome.status).json({
          ok: false,
          error: { code: outcome.code, message: outcome.message },
        });
      }

      await updateBuilder
        .update({
          status: 'verified',
          failure_reason: null,
          chargeable_overtime_minutes: outcome.data.chargeableOvertimeMinutes,
          extra_time_charge: outcome.data.extraTimeCharge,
          resolved_at: outcome.data.verifiedAt,
        })
        .eq('id', challengeId)
        .eq('status', 'pending');

      return res.json({
        ok: true,
        data: {
          challengeId,
          status: 'verified',
          ...outcome.data,
        },
      });
    } catch {
      return sendSafeServerError(res, 500, 'CHALLENGE_VERIFY_ERROR');
    }
  });

  app.post('/api/gate/qr/verify', limiters.gateOtp, async (req, res) => {
    try {
      const supabaseAdmin = createServerSupabaseClient();
      if (!supabaseAdmin) return sendNotConfigured(res);

      const token = String(req.body?.token ?? '').trim();
      const actionType: GatePurpose | null =
        req.body?.actionType === 'entry'
          ? 'entry'
          : req.body?.actionType === 'exit'
            ? 'exit'
            : null;
      const requestedFacilityId =
        typeof req.body?.facilityId === 'string' && req.body.facilityId.trim()
          ? req.body.facilityId.trim()
          : null;

      if (!token || !actionType) {
        return res.status(400).json({ ok: false, error: { code: 'INVALID_REQUEST', message: 'token and actionType are required.' } });
      }

      const verified = verifySignedQrToken({
        token,
        expectedPurpose: actionType,
        expectedFacilityId: requestedFacilityId,
      });
      if (!verified.ok) {
        return res.status(400).json({ ok: false, error: { code: verified.errorCode, message: verified.errorMessage } });
      }

      const { data: booking } = await supabaseAdmin
        .from('bookings')
        .select('id, driver_user_id, listing_id, booking_status')
        .eq('id', verified.payload.bookingId)
        .maybeSingle();

      if (!booking) {
        return res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Booking not found.' } });
      }

      const targetFacilityId = requestedFacilityId ?? booking.listing_id;
      if (booking.listing_id !== targetFacilityId) {
        return res.status(403).json({
          ok: false,
          error: { code: 'QR_FACILITY_MISMATCH', message: 'QR token does not belong to this facility.' },
        });
      }

      // Authenticate either a facility-scoped machine identity (gate:verify_qr)
      // OR an authenticated booking driver / authorized facility owner or staff member.
      const machineId = req.get('x-spotza-machine-id')?.trim();
      const machineSecret = req.get('x-spotza-machine-secret')?.trim();
      let authorized = false;
      let machineRecordId: string | null = null;

      if (machineId && machineSecret) {
        const { data: machineRow } = await (supabaseAdmin as never as {
          from: (t: string) => {
            select: (c: string) => { eq: (k: string, v: string) => { maybeSingle: () => Promise<{ data: Record<string, unknown> | null }> } };
          };
        })
          .from('machine_identities')
          .select('id, facility_id, client_id, identity_type, credential_hash, credential_salt, allowed_scopes, status, key_version, expires_at, revoked_at')
          .eq('client_id', machineId)
          .maybeSingle();

        if (!machineRow) {
          await logMachineAuditEvent(supabaseAdmin, {
            clientId: machineId,
            facilityId: targetFacilityId,
            action: 'qr_verify',
            scopeUsed: 'gate:verify_qr',
            outcome: 'denied',
            clientIp: extractSafeClientIp(req),
            details: { reason: 'MACHINE_NOT_FOUND' },
          });
          return res.status(401).json({ ok: false, error: { code: 'MACHINE_INVALID_SECRET', message: 'Invalid machine credential.' } });
        }

        const record: MachineIdentityRecord = {
          id: String(machineRow.id),
          facilityId: (machineRow.facility_id as string | null) ?? null,
          clientId: String(machineRow.client_id),
          identityType: String(machineRow.identity_type) as MachineIdentityType,
          credentialHash: String(machineRow.credential_hash),
          credentialSalt: String(machineRow.credential_salt),
          allowedScopes: Array.isArray(machineRow.allowed_scopes)
            ? (machineRow.allowed_scopes as string[])
            : [],
          status: String(machineRow.status) as MachineIdentityRecord['status'],
          keyVersion: Number(machineRow.key_version ?? 1),
          expiresAt: (machineRow.expires_at as string | null) ?? null,
          revokedAt: (machineRow.revoked_at as string | null) ?? null,
        };

        const machineCheck = verifyMachineAccess({
          record,
          candidateSecret: machineSecret,
          requiredScope: 'gate:verify_qr',
          targetFacilityId,
        });

        await logMachineAuditEvent(supabaseAdmin, {
          machineIdentityId: record.id,
          clientId: record.clientId,
          facilityId: targetFacilityId,
          action: 'qr_verify',
          scopeUsed: 'gate:verify_qr',
          outcome: machineCheck.ok ? 'success' : 'denied',
          clientIp: extractSafeClientIp(req),
          details: machineCheck.ok ? { bookingId: booking.id, actionType } : { code: machineCheck.code },
        });

        if (!machineCheck.ok) {
          return res.status(403).json({
            ok: false,
            error: { code: machineCheck.code, message: machineCheck.message },
          });
        }

        machineRecordId = record.id;
        authorized = true;
      } else {
        const authCtx = await resolveAuthenticatedActiveUser(supabaseAdmin, req);
        if (!authCtx) {
          return res.status(401).json({ ok: false, error: { code: 'UNAUTHORIZED', message: 'Authentication required to verify QR token.' } });
        }
        if (authCtx.suspended) {
          return res.status(403).json({ ok: false, error: { code: 'ACCOUNT_SUSPENDED', message: 'Account is suspended.' } });
        }
        authorized =
          booking.driver_user_id === authCtx.user.id ||
          (await isAuthorizedFacilityStaffOrOwner(supabaseAdmin, authCtx.user.id, booking.listing_id));
      }

      if (!authorized) {
        return res.status(403).json({
          ok: false,
          error: { code: 'FORBIDDEN', message: 'Not authorized to scan QR tokens for this facility.' },
        });
      }

      const { data: rpcData, error: rpcError } = await (supabaseAdmin as never as {
        rpc: (
          fn: string,
          args: Record<string, unknown>
        ) => Promise<{ data: Array<Record<string, unknown>> | null; error: { message: string } | null }>;
      }).rpc('consume_gate_qr_and_transition', {
        p_booking_id: verified.payload.bookingId,
        p_facility_id: targetFacilityId,
        p_action_type: actionType,
        p_jti: verified.payload.jti,
      });

      if (rpcError) {
        return sendSafeServerError(res, 500, 'QR_TRANSITION_FAILED');
      }

      const transition = (rpcData ?? [])[0];
      if (!transition || !transition.ok) {
        const errCode = String(transition?.error_code ?? 'QR_REJECTED');
        return res.status(errCode === 'QR_ALREADY_USED' || errCode === 'QR_REVOKED' ? 409 : 400).json({
          ok: false,
          error: {
            code: errCode,
            message: String(transition?.error_message ?? 'QR verification rejected.'),
          },
        });
      }

      if (machineRecordId) {
        await (supabaseAdmin as never as {
          from: (t: string) => { update: (v: Record<string, unknown>) => { eq: (k: string, v: string) => Promise<unknown> } };
        })
          .from('machine_identities')
          .update({ last_used_at: new Date().toISOString() })
          .eq('id', machineRecordId);
      }

      const exitSettlement =
        actionType === 'exit'
          ? await fetchExitSettlementSummarySafe(supabaseAdmin, verified.payload.bookingId)
          : null;

      return res.json({
        ok: true,
        data: {
          bookingId: verified.payload.bookingId,
          facilityId: booking.listing_id,
          purpose: verified.payload.purpose,
          bookingStatus: String(transition.booking_status ?? ''),
          chargeableOvertimeMinutes: Number(transition.chargeable_overtime_minutes ?? 0),
          extraTimeCharge: Number(transition.extra_time_charge ?? 0),
          verifiedAt: String(transition.verified_at ?? new Date().toISOString()),
          expiresAt: new Date(verified.payload.exp * 1000).toISOString(),
          ...(exitSettlement ? { exitSettlement } : {}),
        },
      });
    } catch {
      return sendSafeServerError(res, 500, 'QR_VERIFY_ERROR');
    }
  });

  // ---------------------------------------------------------------------------
  // EXIT BILLING, ONLINE BALANCE ORDERS, CASH SETTLEMENT & ADJUSTMENTS
  // ---------------------------------------------------------------------------
  app.get('/api/bookings/:bookingId/exit-settlement', limiters.gateOtp, async (req, res) => {
    try {
      const supabaseAdmin = createServerSupabaseClient();
      if (!supabaseAdmin) return sendNotConfigured(res);

      const authCtx = await resolveAuthenticatedActiveUser(supabaseAdmin, req);
      if (!authCtx) {
        return res.status(401).json({ ok: false, error: { code: 'UNAUTHORIZED', message: 'Sign in required.' } });
      }
      if (authCtx.suspended) {
        return res.status(403).json({ ok: false, error: { code: 'ACCOUNT_SUSPENDED', message: 'Account is suspended.' } });
      }

      const bookingId = String(req.params.bookingId ?? '').trim();
      const { data: booking } = await (supabaseAdmin as never as {
        from: (t: string) => {
          select: (c: string) => { eq: (k: string, v: string) => { maybeSingle: () => Promise<{ data: Record<string, unknown> | null }> } };
        };
      })
        .from('bookings')
        .select(EXIT_SETTLEMENT_BOOKING_COLUMNS)
        .eq('id', bookingId)
        .maybeSingle();

      if (!booking) {
        return res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Booking not found.' } });
      }

      const isDriver = String(booking.driver_user_id) === authCtx.user.id;
      const isViewer =
        isDriver ||
        (await isAuthorizedFacilityViewer(supabaseAdmin, authCtx.user.id, String(booking.listing_id)));
      if (!isViewer) {
        return res.status(403).json({ ok: false, error: { code: 'FORBIDDEN', message: 'Not authorized to view this exit settlement.' } });
      }

      const summary = buildDualInterfaceSettlementSummary(booking);

      const [eventsRes, paymentsRes, cashRes, adjustmentsRes] = await Promise.all([
        (supabaseAdmin as never as {
          from: (t: string) => {
            select: (c: string) => { eq: (k: string, v: string) => { order: (k: string, o: { ascending: boolean }) => Promise<{ data: Array<Record<string, unknown>> | null }> } };
          };
        })
          .from('exit_settlement_events')
          .select('id, previous_state, new_state, amount_already_paid, final_parking_amount, amount_due, payment_method, reference, actor_role, created_at')
          .eq('booking_id', bookingId)
          .order('created_at', { ascending: true }),
        (supabaseAdmin as never as {
          from: (t: string) => {
            select: (c: string) => { eq: (k: string, v: string) => { order: (k: string, o: { ascending: boolean }) => Promise<{ data: Array<Record<string, unknown>> | null }> } };
          };
        })
          .from('payments')
          .select('id, gateway_provider, order_id, payment_id, amount, currency, status, payment_purpose, created_at')
          .eq('booking_id', bookingId)
          .order('created_at', { ascending: false }),
        (supabaseAdmin as never as {
          from: (t: string) => {
            select: (c: string) => { eq: (k: string, v: string) => { maybeSingle: () => Promise<{ data: Record<string, unknown> | null }> } };
          };
        })
          .from('cash_collection_ledger')
          .select('id, collected_amount, commission_due_amount, net_owner_cash, collection_status, collector_user_id, collected_at, transaction_reference, payment_method, refund_amount, correction_reason, notes')
          .eq('booking_id', bookingId)
          .maybeSingle(),
        (supabaseAdmin as never as {
          from: (t: string) => {
            select: (c: string) => { eq: (k: string, v: string) => { order: (k: string, o: { ascending: boolean }) => Promise<{ data: Array<Record<string, unknown>> | null }> } };
          };
        })
          .from('cash_ledger_adjustments')
          .select('id, adjustment_type, previous_amount, adjusted_amount, delta_amount, reason, transaction_reference, performed_by_user_id, created_at')
          .eq('booking_id', bookingId)
          .order('created_at', { ascending: false }),
      ]);

      return res.json({
        ok: true,
        data: {
          summary,
          events: eventsRes.data ?? [],
          payments: paymentsRes.data ?? [],
          cashLedger: cashRes.data ?? null,
          adjustments: adjustmentsRes.data ?? [],
        },
      });
    } catch {
      return sendSafeServerError(res, 500, 'EXIT_SETTLEMENT_FETCH_ERROR');
    }
  });

  app.post('/api/bookings/:bookingId/exit-payment/order', limiters.gateOtp, async (req, res) => {
    try {
      const supabaseAdmin = createServerSupabaseClient();
      if (!supabaseAdmin) return sendNotConfigured(res);

      const authCtx = await resolveAuthenticatedActiveUser(supabaseAdmin, req);
      if (!authCtx) {
        return res.status(401).json({ ok: false, error: { code: 'UNAUTHORIZED', message: 'Sign in required.' } });
      }
      if (authCtx.suspended) {
        return res.status(403).json({ ok: false, error: { code: 'ACCOUNT_SUSPENDED', message: 'Account is suspended.' } });
      }

      const bookingId = String(req.params.bookingId ?? '').trim();
      const requestedProvider = String(req.body?.provider ?? process.env.SPOTZA_DEFAULT_PAYMENT_PROVIDER ?? 'razorpay')
        .trim()
        .toLowerCase();
      if (requestedProvider !== 'razorpay' && requestedProvider !== 'stripe' && requestedProvider !== 'custom_partner') {
        return res.status(400).json({ ok: false, error: { code: 'INVALID_PROVIDER', message: 'Unsupported payment provider.' } });
      }

      const providerSecret =
        requestedProvider === 'stripe'
          ? (process.env.STRIPE_WEBHOOK_SECRET ?? '').trim()
          : requestedProvider === 'razorpay'
            ? (process.env.RAZORPAY_WEBHOOK_SECRET ?? '').trim()
            : (process.env.CUSTOM_PARTNER_WEBHOOK_SECRET ?? '').trim();

      if (!providerSecret) {
        return res.status(503).json({
          ok: false,
          error: {
            code: 'GATEWAY_NOT_CONFIGURED',
            message: `Online payment provider (${requestedProvider}) is not configured on this server. Settle via authorized cash collection or configure gateway secrets.`,
          },
        });
      }

      const { data: booking } = await supabaseAdmin
        .from('bookings')
        .select('id, booking_reference, driver_user_id, currency')
        .eq('id', bookingId)
        .maybeSingle();

      if (!booking) {
        return res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Booking not found.' } });
      }
      if (booking.driver_user_id !== authCtx.user.id) {
        return res.status(403).json({ ok: false, error: { code: 'FORBIDDEN', message: 'Only the booking driver may initiate an exit balance payment order.' } });
      }

      const orderId = generateServerOrderId('exit', booking.booking_reference);
      const idempotencyKey =
        typeof req.body?.idempotencyKey === 'string' && req.body.idempotencyKey.trim()
          ? req.body.idempotencyKey.trim().slice(0, 120)
          : null;

      // Authoritative amount is computed strictly inside PostgreSQL; client-sent amounts are ignored.
      const { data: orderData, error: orderErr } = await (supabaseAdmin as never as {
        rpc: (fn: string, args: Record<string, unknown>) => Promise<{ data: Array<Record<string, unknown>> | null; error: { message: string } | null }>;
      }).rpc('create_exit_payment_order_atomic', {
        p_booking_id: bookingId,
        p_gateway_provider: requestedProvider,
        p_order_id: orderId,
        p_currency: booking.currency || 'INR',
        p_idempotency_key: idempotencyKey,
      });

      if (orderErr) {
        return sendSafeServerError(res, 500, 'EXIT_ORDER_CREATE_FAILED');
      }

      const orderRow = (orderData ?? [])[0];
      if (!orderRow || !orderRow.ok) {
        const errCode = String(orderRow?.error_code ?? 'ORDER_REJECTED');
        return res.status(errCode === 'ALREADY_SETTLED' || errCode === 'NO_BALANCE_DUE' ? 409 : 400).json({
          ok: false,
          error: { code: errCode, message: String(orderRow?.error_message ?? 'Unable to create exit payment order.') },
        });
      }

      return res.status(201).json({
        ok: true,
        data: {
          paymentId: String(orderRow.payment_id),
          orderId: String(orderRow.order_id),
          provider: requestedProvider,
          amount: Number(orderRow.amount),
          currency: String(orderRow.currency),
          status: String(orderRow.status),
        },
      });
    } catch {
      return sendSafeServerError(res, 500, 'EXIT_ORDER_ERROR');
    }
  });

  app.post('/api/bookings/:bookingId/exit-payment/verify', limiters.gateOtp, async (req, res) => {
    try {
      const supabaseAdmin = createServerSupabaseClient();
      if (!supabaseAdmin) return sendNotConfigured(res);

      const authCtx = await resolveAuthenticatedActiveUser(supabaseAdmin, req);
      if (!authCtx) {
        return res.status(401).json({ ok: false, error: { code: 'UNAUTHORIZED', message: 'Sign in required.' } });
      }
      if (authCtx.suspended) {
        return res.status(403).json({ ok: false, error: { code: 'ACCOUNT_SUSPENDED', message: 'Account is suspended.' } });
      }

      const bookingId = String(req.params.bookingId ?? '').trim();
      const { data: booking } = await supabaseAdmin
        .from('bookings')
        .select('id, driver_user_id, listing_id')
        .eq('id', bookingId)
        .maybeSingle();

      if (!booking) {
        return res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Booking not found.' } });
      }
      const allowed =
        booking.driver_user_id === authCtx.user.id ||
        (await isAuthorizedFacilityStaffOrOwner(supabaseAdmin, authCtx.user.id, booking.listing_id));
      if (!allowed) {
        return res.status(403).json({ ok: false, error: { code: 'FORBIDDEN', message: 'Not authorized to verify payment for this booking.' } });
      }

      const provider = String(req.body?.provider ?? '').trim().toLowerCase();
      if (provider !== 'razorpay' && provider !== 'stripe' && provider !== 'custom_partner') {
        return res.status(400).json({ ok: false, error: { code: 'INVALID_PROVIDER', message: 'Unsupported payment provider.' } });
      }
      const secret =
        provider === 'stripe'
          ? (process.env.STRIPE_WEBHOOK_SECRET ?? '').trim()
          : provider === 'razorpay'
            ? (process.env.RAZORPAY_WEBHOOK_SECRET ?? '').trim()
            : (process.env.CUSTOM_PARTNER_WEBHOOK_SECRET ?? '').trim();

      if (!secret) {
        return res.status(503).json({
          ok: false,
          error: { code: 'GATEWAY_NOT_CONFIGURED', message: 'Gateway verification secret is not configured.' },
        });
      }

      const orderId = String(req.body?.orderId ?? '').trim();
      const eventId = String(req.body?.eventId ?? '').trim();
      const providerPaymentId = String(req.body?.providerPaymentId ?? '').trim() || null;
      const signature = String(req.body?.signature ?? '').trim();
      const rawSignedPayload = String(req.body?.rawPayload ?? '');
      const statusCandidate = String(req.body?.targetStatus ?? 'captured').trim().toLowerCase();
      const targetStatus =
        statusCandidate === 'succeeded' ||
        statusCandidate === 'captured' ||
        statusCandidate === 'failed' ||
        statusCandidate === 'processing' ||
        statusCandidate === 'pending'
          ? statusCandidate
          : 'processing';
      const amount = Number(req.body?.amount ?? 0);
      const currency = String(req.body?.currency ?? 'INR').trim().toUpperCase();

      if (!orderId || !eventId || !rawSignedPayload || !signature) {
        return res.status(400).json({
          ok: false,
          error: { code: 'MISSING_VERIFICATION_PROOF', message: 'Signed gateway callback proof (orderId, eventId, rawPayload, signature) is required; frontend success flags are never trusted.' },
        });
      }

      const sigValid = verifyGatewayCallbackSignature({
        secret,
        rawPayload: rawSignedPayload,
        signature,
      });
      if (!sigValid) {
        return res.status(401).json({
          ok: false,
          error: { code: 'INVALID_SIGNATURE', message: 'Gateway signature verification failed.' },
        });
      }

      const payloadSha256 = await sha256Hex(rawSignedPayload);
      const { data: settleData, error: settleErr } = await (supabaseAdmin as never as {
        rpc: (fn: string, args: Record<string, unknown>) => Promise<{ data: Array<Record<string, unknown>> | null; error: { message: string } | null }>;
      }).rpc('settle_exit_online_payment_atomic', {
        p_provider: provider,
        p_event_id: eventId,
        p_event_type: `exit_payment.${targetStatus}`,
        p_order_id: orderId,
        p_provider_payment_id: providerPaymentId,
        p_target_payment_status: targetStatus,
        p_amount: amount,
        p_currency: currency,
        p_signature_verified: true,
        p_payload_sha256: payloadSha256,
        p_raw_payload: { orderId, eventId, providerPaymentId, targetStatus, amount, currency },
      });

      if (settleErr) {
        return sendSafeServerError(res, 500, 'EXIT_PAYMENT_VERIFY_FAILED');
      }

      const row = (settleData ?? [])[0];
      if (!row || !row.ok) {
        return res.status(400).json({
          ok: false,
          error: { code: String(row?.error_code ?? 'PAYMENT_REJECTED'), message: String(row?.error_message ?? 'Payment verification rejected.') },
        });
      }

      const summary = await fetchExitSettlementSummarySafe(supabaseAdmin, bookingId);
      return res.json({
        ok: true,
        data: {
          processingStatus: String(row.processing_status ?? 'processed'),
          exitSettlementStatus: String(row.exit_settlement_status ?? ''),
          amountDue: Number(row.amount_due ?? 0),
          amountAlreadyPaid: Number(row.amount_already_paid ?? 0),
          summary,
        },
      });
    } catch {
      return sendSafeServerError(res, 500, 'EXIT_PAYMENT_VERIFY_ERROR');
    }
  });

  app.post('/api/bookings/:bookingId/exit-cash-settlement', limiters.gateOtp, async (req, res) => {
    try {
      const supabaseAdmin = createServerSupabaseClient();
      if (!supabaseAdmin) return sendNotConfigured(res);

      const authCtx = await resolveAuthenticatedActiveUser(supabaseAdmin, req);
      if (!authCtx) {
        return res.status(401).json({ ok: false, error: { code: 'UNAUTHORIZED', message: 'Sign in required.' } });
      }
      if (authCtx.suspended) {
        return res.status(403).json({ ok: false, error: { code: 'ACCOUNT_SUSPENDED', message: 'Account is suspended.' } });
      }

      const bookingId = String(req.params.bookingId ?? '').trim();
      const { data: booking } = await (supabaseAdmin as never as {
        from: (t: string) => {
          select: (c: string) => { eq: (k: string, v: string) => { maybeSingle: () => Promise<{ data: Record<string, unknown> | null }> } };
        };
      })
        .from('bookings')
        .select(EXIT_SETTLEMENT_BOOKING_COLUMNS)
        .eq('id', bookingId)
        .maybeSingle();

      if (!booking) {
        return res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Booking not found.' } });
      }

      const listingId = String(booking.listing_id);
      const authorized = await isAuthorizedFacilityStaffOrOwner(supabaseAdmin, authCtx.user.id, listingId);
      if (!authorized) {
        return res.status(403).json({
          ok: false,
          error: { code: 'FORBIDDEN', message: 'Only authorized facility owners or staff with manage_bookings permission may record cash settlement.' },
        });
      }

      const receivedAmount = Number(req.body?.receivedAmount);
      const notes = typeof req.body?.notes === 'string' ? req.body.notes.trim().slice(0, 500) : null;
      const summaryBefore = buildDualInterfaceSettlementSummary(booking);

      const validation = validateCashSettlementAmount({
        receivedAmount,
        expectedAmountDue: summaryBefore.amountDue,
        alreadySettled:
          summaryBefore.exitSettlementStatus === 'CASH_SETTLED' ||
          summaryBefore.exitSettlementStatus === 'EXIT_COMPLETED' ||
          summaryBefore.cashPaymentStatus === 'paid_cash',
      });
      if (!validation.ok) {
        return res.status(validation.code === 'CASH_ALREADY_SETTLED' ? 409 : 400).json({
          ok: false,
          error: { code: validation.code, message: validation.message },
        });
      }

      const txRef = generateServerOrderId('cash', summaryBefore.bookingReference).toUpperCase();
      const { data: settleData, error: settleErr } = await (supabaseAdmin as never as {
        rpc: (fn: string, args: Record<string, unknown>) => Promise<{ data: Array<Record<string, unknown>> | null; error: { message: string } | null }>;
      }).rpc('record_exit_cash_settlement', {
        p_booking_id: bookingId,
        p_received_amount: validation.normalizedAmount,
        p_transaction_reference: txRef,
        p_actor_user_id: authCtx.user.id,
        p_notes: notes,
      });

      if (settleErr) {
        return sendSafeServerError(res, 500, 'CASH_SETTLEMENT_FAILED');
      }

      const row = (settleData ?? [])[0];
      if (!row || !row.ok) {
        const errCode = String(row?.error_code ?? 'CASH_SETTLEMENT_REJECTED');
        return res.status(errCode === 'CASH_ALREADY_SETTLED' ? 409 : 400).json({
          ok: false,
          error: { code: errCode, message: String(row?.error_message ?? 'Cash settlement rejected.') },
        });
      }

      await logSanitizedAuthEvent(supabaseAdmin, {
        eventType: 'exit_cash_settled',
        severity: 'info',
        outcome: 'success',
        actorUserId: authCtx.user.id,
        actorEmail: authCtx.user.email ?? null,
        facilityId: listingId,
        clientIp: extractSafeClientIp(req),
        userAgent: req.get('user-agent') ?? null,
        reasonCode: 'CASH_SETTLED',
        metadata: {
          bookingId,
          bookingReference: summaryBefore.bookingReference,
          collectedAmount: Number(row.collected_amount ?? validation.normalizedAmount),
          transactionReference: String(row.transaction_reference ?? txRef),
        },
      });

      const summary = await fetchExitSettlementSummarySafe(supabaseAdmin, bookingId);
      return res.json({
        ok: true,
        data: {
          bookingId,
          bookingReference: String(row.booking_reference ?? summaryBefore.bookingReference),
          exitSettlementStatus: String(row.exit_settlement_status ?? 'CASH_SETTLED'),
          collectedAmount: Number(row.collected_amount ?? validation.normalizedAmount),
          transactionReference: String(row.transaction_reference ?? txRef),
          settledAt: String(row.settled_at ?? new Date().toISOString()),
          recordedByUserId: authCtx.user.id,
          summary,
        },
      });
    } catch {
      return sendSafeServerError(res, 500, 'CASH_SETTLEMENT_ERROR');
    }
  });

  app.post('/api/bookings/:bookingId/cash-adjustment', limiters.adminOps, async (req, res) => {
    try {
      const supabaseAdmin = createServerSupabaseClient();
      if (!supabaseAdmin) return sendNotConfigured(res);

      const authCtx = await resolveAuthenticatedActiveUser(supabaseAdmin, req);
      if (!authCtx) {
        return res.status(401).json({ ok: false, error: { code: 'UNAUTHORIZED', message: 'Sign in required.' } });
      }
      if (authCtx.suspended) {
        return res.status(403).json({ ok: false, error: { code: 'ACCOUNT_SUSPENDED', message: 'Account is suspended.' } });
      }

      const bookingId = String(req.params.bookingId ?? '').trim();
      const { data: booking } = await supabaseAdmin
        .from('bookings')
        .select('id, booking_reference, listing_id')
        .eq('id', bookingId)
        .maybeSingle();
      if (!booking) {
        return res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Booking not found.' } });
      }

      const ownerOk = await isFacilityOwner(supabaseAdmin, authCtx.user.id, booking.listing_id);
      if (!ownerOk) {
        return res.status(403).json({
          ok: false,
          error: { code: 'FORBIDDEN', message: 'Only the facility owner may record auditable cash corrections or refunds.' },
        });
      }

      const adjustmentType = String(req.body?.adjustmentType ?? '').trim();
      const adjustedAmount = Number(req.body?.adjustedAmount ?? 0);
      const reason = String(req.body?.reason ?? '').trim();
      const txRef = `ADJ-${booking.booking_reference}-${Date.now()}`;

      const { data: adjData, error: adjErr } = await (supabaseAdmin as never as {
        rpc: (fn: string, args: Record<string, unknown>) => Promise<{ data: Array<Record<string, unknown>> | null; error: { message: string } | null }>;
      }).rpc('record_cash_ledger_adjustment', {
        p_booking_id: bookingId,
        p_adjustment_type: adjustmentType,
        p_adjusted_amount: adjustedAmount,
        p_reason: reason,
        p_actor_user_id: authCtx.user.id,
        p_transaction_reference: txRef,
      });

      if (adjErr) {
        return sendSafeServerError(res, 500, 'CASH_ADJUSTMENT_FAILED');
      }

      const row = (adjData ?? [])[0];
      if (!row || !row.ok) {
        return res.status(400).json({
          ok: false,
          error: { code: String(row?.error_code ?? 'ADJUSTMENT_REJECTED'), message: String(row?.error_message ?? 'Cash adjustment rejected.') },
        });
      }

      return res.status(201).json({
        ok: true,
        data: {
          adjustmentId: String(row.adjustment_id),
          deltaAmount: Number(row.delta_amount ?? 0),
          transactionReference: txRef,
        },
      });
    } catch {
      return sendSafeServerError(res, 500, 'CASH_ADJUSTMENT_ERROR');
    }
  });

  // ---------------------------------------------------------------------------
  // ADMIN IAM, MANDATORY MFA, RECOVERY CODES & AUDIT INTEGRITY
  // ---------------------------------------------------------------------------
  app.get('/api/admin/iam/context', limiters.adminOps, async (req, res) => {
    try {
      const store = resolveServerSupabaseStore();
      if (!store) return sendNotConfigured(res);

      const authResult = await authenticateAdminActor(
        store,
        req.get('authorization'),
        extractRequestContext(req),
        { requireMfa: requireAdminMfa }
      );
      if (!authResult.ok) {
        return res.status(authResult.response.status).json(authResult.response.body);
      }

      return res.json({
        ok: true,
        data: {
          account: authResult.actor.account,
          assignments: authResult.actor.assignments,
        },
      });
    } catch {
      return sendSafeServerError(res, 500, 'INTERNAL_ERROR');
    }
  });

  app.get('/api/admin/iam/mfa/status', limiters.mfaOps, async (req, res) => {
    try {
      const store = resolveServerSupabaseStore();
      if (!store) return sendNotConfigured(res);

      const authResult = await authenticateAdminActor(
        store,
        req.get('authorization'),
        extractRequestContext(req),
        { requireMfa: false }
      );
      if (!authResult.ok) {
        return res.status(authResult.response.status).json(authResult.response.body);
      }

      const claims = extractVerifiedJwtMfaClaims(extractBearerToken(req));
      return res.json({
        ok: true,
        data: {
          mfaRequired: requireAdminMfa,
          currentAal: claims.aal ?? 'aal1',
          verifiedForPrivilegedOps: claims.aal === 'aal2',
        },
      });
    } catch {
      return sendSafeServerError(res, 500, 'MFA_STATUS_ERROR');
    }
  });

  app.post('/api/admin/iam/mfa/recovery-codes', limiters.mfaOps, async (req, res) => {
    try {
      const supabaseAdmin = createServerSupabaseClient();
      const store = supabaseAdmin ? createSupabaseAdminIamStore(supabaseAdmin as never) : null;
      if (!supabaseAdmin || !store) return sendNotConfigured(res);

      const authResult = await authenticateAdminActor(
        store,
        req.get('authorization'),
        extractRequestContext(req),
        { requireMfa: requireAdminMfa, requireRecentReauth: true }
      );
      if (!authResult.ok) {
        return res.status(authResult.response.status).json(authResult.response.body);
      }

      const batchId = randomUUID();
      const generated = generateAdminRecoveryCodes(8);

      // Invalidate previous unused recovery codes and store only scrypt+SHA-256 hashes
      await (supabaseAdmin as never as {
        from: (t: string) => {
          delete: () => { eq: (k: string, v: string) => Promise<{ error: unknown }> };
          insert: (v: Array<Record<string, unknown>>) => Promise<{ error: { message: string } | null }>;
        };
      })
        .from('admin_mfa_recovery_codes')
        .delete()
        .eq('admin_account_id', authResult.actor.account.id);

      await (supabaseAdmin as never as {
        from: (t: string) => {
          insert: (v: Array<Record<string, unknown>>) => Promise<{ error: { message: string } | null }>;
        };
      })
        .from('admin_mfa_recovery_codes')
        .insert(
          generated.hashedRecords.map((rec) => ({
            admin_account_id: authResult.actor.account.id,
            batch_id: batchId,
            code_hash: rec.codeHash,
            salt: rec.salt,
          }))
        );

      return res.json({
        ok: true,
        data: {
          batchId,
          recoveryCodes: generated.plaintextCodes,
          warning: 'Store these single-use recovery codes securely. They will not be shown again.',
        },
      });
    } catch {
      return sendSafeServerError(res, 500, 'MFA_RECOVERY_ISSUE_ERROR');
    }
  });

  app.post('/api/admin/iam/mfa/verify-recovery', limiters.mfaOps, async (req, res) => {
    try {
      const supabaseAdmin = createServerSupabaseClient();
      const store = supabaseAdmin ? createSupabaseAdminIamStore(supabaseAdmin as never) : null;
      if (!supabaseAdmin || !store) return sendNotConfigured(res);

      const authResult = await authenticateAdminActor(
        store,
        req.get('authorization'),
        extractRequestContext(req),
        { requireMfa: false }
      );
      if (!authResult.ok) {
        return res.status(authResult.response.status).json(authResult.response.body);
      }

      const candidateCode = String(req.body?.code ?? '').trim();
      if (!candidateCode) {
        return res.status(400).json({ ok: false, error: { code: 'INVALID_CODE', message: 'Recovery code is required.' } });
      }

      const { data: rows } = await (supabaseAdmin as never as {
        from: (t: string) => {
          select: (c: string) => {
            eq: (k: string, v: string) => {
              is: (k2: string, v2: null) => Promise<{
                data: Array<{ id: string; code_hash: string; salt: string }> | null;
              }>;
            };
          };
        };
      })
        .from('admin_mfa_recovery_codes')
        .select('id, code_hash, salt')
        .eq('admin_account_id', authResult.actor.account.id)
        .is('used_at', null);

      const matched = (rows ?? []).find((r) =>
        verifyRecoveryCodeHash(candidateCode, { codeHash: r.code_hash, salt: r.salt })
      );

      if (!matched) {
        await logSanitizedAuthEvent(supabaseAdmin, {
          eventType: 'mfa_recovery_failed',
          severity: 'warning',
          outcome: 'failure',
          actorUserId: authResult.actor.account.user_id,
          actorEmail: authResult.actor.account.admin_email,
          clientIp: extractSafeClientIp(req),
          userAgent: req.get('user-agent') ?? null,
          reasonCode: 'INVALID_RECOVERY_CODE',
        });
        return res.status(401).json({
          ok: false,
          error: { code: 'INVALID_RECOVERY_CODE', message: 'Invalid or already used recovery code.' },
        });
      }

      const { data: consumed } = await (supabaseAdmin as never as {
        from: (t: string) => {
          update: (v: Record<string, unknown>) => {
            eq: (k: string, v: string) => {
              is: (k2: string, v2: null) => {
                select: (c: string) => { maybeSingle: () => Promise<{ data: { id: string } | null }> };
              };
            };
          };
        };
      })
        .from('admin_mfa_recovery_codes')
        .update({ used_at: new Date().toISOString() })
        .eq('id', matched.id)
        .is('used_at', null)
        .select('id')
        .maybeSingle();

      if (!consumed) {
        return res.status(409).json({
          ok: false,
          error: { code: 'RECOVERY_CODE_ALREADY_USED', message: 'Recovery code has already been consumed.' },
        });
      }

      await logSanitizedAuthEvent(supabaseAdmin, {
        eventType: 'mfa_recovery_consumed',
        severity: 'warning',
        outcome: 'success',
        actorUserId: authResult.actor.account.user_id,
        actorEmail: authResult.actor.account.admin_email,
        clientIp: extractSafeClientIp(req),
        userAgent: req.get('user-agent') ?? null,
        reasonCode: 'SINGLE_USE_RECOVERY',
      });

      return res.json({
        ok: true,
        data: {
          verified: true,
          singleUseConsumed: true,
          aalElevated: false,
          note: 'Recovery code verified for incident recovery only. Re-enroll and verify a TOTP authenticator to obtain an AAL2 session.',
        },
      });
    } catch {
      return sendSafeServerError(res, 500, 'MFA_RECOVERY_VERIFY_ERROR');
    }
  });

  app.post('/api/admin/iam/bootstrap', limiters.adminProvision, async (req, res) => {
    try {
      const store = resolveServerSupabaseStore();
      if (!store) return sendNotConfigured(res);

      const result = await bootstrapPrincipalAdmin(store, getServerIamEnv(), {
        authorizationHeader: req.get('authorization'),
        bootstrapSecretHeader: req.get('x-spotza-bootstrap-secret'),
        fullName:
          typeof req.body?.fullName === 'string' ? req.body.fullName : undefined,
        requestContext: extractRequestContext(req),
      });
      return res.status(result.status).json(result.body);
    } catch {
      return sendSafeServerError(res, 500, 'BOOTSTRAP_ERROR');
    }
  });

  app.get('/api/admin/iam/directory', limiters.adminOps, async (req, res) => {
    try {
      const store = resolveServerSupabaseStore();
      if (!store) return sendNotConfigured(res);

      const result = await getAdminDirectory(store, req.get('authorization'));
      return res.status(result.status).json(result.body);
    } catch {
      return sendSafeServerError(res, 500, 'DIRECTORY_ERROR');
    }
  });

  app.get('/api/admin/iam/audit-logs', limiters.adminOps, async (req, res) => {
    try {
      const store = resolveServerSupabaseStore();
      if (!store) return sendNotConfigured(res);

      const actionType =
        typeof req.query.actionType === 'string'
          ? req.query.actionType
          : undefined;
      const limit =
        typeof req.query.limit === 'string' ? Number(req.query.limit) : undefined;

      const result = await getAdminAuditLogs(store, req.get('authorization'), {
        actionType,
        limit: Number.isFinite(limit) ? limit : 100,
      });
      return res.status(result.status).json(result.body);
    } catch {
      return sendSafeServerError(res, 500, 'AUDIT_LOG_ERROR');
    }
  });

  app.get('/api/admin/iam/audit-logs/integrity', limiters.adminOps, async (req, res) => {
    try {
      const supabaseAdmin = createServerSupabaseClient();
      const store = supabaseAdmin ? createSupabaseAdminIamStore(supabaseAdmin as never) : null;
      if (!supabaseAdmin || !store) return sendNotConfigured(res);

      const authResult = await authenticateAdminActor(
        store,
        req.get('authorization'),
        extractRequestContext(req),
        { requireMfa: requireAdminMfa }
      );
      if (!authResult.ok) {
        return res.status(authResult.response.status).json(authResult.response.body);
      }

      const { data, error } = await (supabaseAdmin as never as {
        rpc: (fn: string) => Promise<{ data: Array<Record<string, unknown>> | null; error: { message: string } | null }>;
      }).rpc('verify_admin_audit_chain');

      if (error) {
        return sendSafeServerError(res, 500, 'AUDIT_CHAIN_CHECK_FAILED');
      }

      const row = (data ?? [])[0] ?? {};
      const verification = {
        ok: Boolean(row.ok),
        checkedCount: Number(row.checked_count ?? 0),
        brokenAtId: (row.broken_at_id as string | null) ?? null,
        latestSequenceNo: row.latest_sequence_no !== null && row.latest_sequence_no !== undefined ? Number(row.latest_sequence_no) : null,
        latestEntryHash: (row.latest_entry_hash as string | null) ?? null,
        reason: (row.reason as 'PREV_HASH_MISMATCH' | 'ENTRY_HASH_MISMATCH' | null) ?? null,
      };

      return res.json({
        ok: true,
        data: {
          verification,
          externalAnchor: buildExternalAnchorPayload(verification),
        },
      });
    } catch {
      return sendSafeServerError(res, 500, 'AUDIT_INTEGRITY_ERROR');
    }
  });

  app.post('/api/admin/iam/audit-logs/anchor', limiters.adminOps, async (req, res) => {
    try {
      const supabaseAdmin = createServerSupabaseClient();
      const store = supabaseAdmin ? createSupabaseAdminIamStore(supabaseAdmin as never) : null;
      if (!supabaseAdmin || !store) return sendNotConfigured(res);

      const authResult = await authenticateAdminActor(
        store,
        req.get('authorization'),
        extractRequestContext(req),
        { requireMfa: requireAdminMfa, requireRecentReauth: requireAdminMfa }
      );
      if (!authResult.ok) {
        return res.status(authResult.response.status).json(authResult.response.body);
      }

      const { data, error } = await (supabaseAdmin as never as {
        rpc: (fn: string) => Promise<{ data: Array<Record<string, unknown>> | null; error: { message: string } | null }>;
      }).rpc('verify_admin_audit_chain');

      if (error) {
        return sendSafeServerError(res, 500, 'AUDIT_CHAIN_CHECK_FAILED');
      }

      const row = (data ?? [])[0] ?? {};
      const verification = {
        ok: Boolean(row.ok),
        checkedCount: Number(row.checked_count ?? 0),
        brokenAtId: (row.broken_at_id as string | null) ?? null,
        latestSequenceNo:
          row.latest_sequence_no !== null && row.latest_sequence_no !== undefined
            ? Number(row.latest_sequence_no)
            : null,
        latestEntryHash: (row.latest_entry_hash as string | null) ?? null,
        reason: (row.reason as 'PREV_HASH_MISMATCH' | 'ENTRY_HASH_MISMATCH' | null) ?? null,
      };

      const anchor = buildExternalAnchorPayload(verification);
      const delivery = await deliverExternalAuditAnchor({
        anchor,
        webhookUrl: process.env.SPOTZA_AUDIT_ANCHOR_WEBHOOK_URL,
        signingSecret: process.env.SPOTZA_AUDIT_ANCHOR_SECRET,
      });

      await (supabaseAdmin as never as {
        from: (t: string) => { insert: (v: Record<string, unknown>) => Promise<{ error: unknown }> };
      })
        .from('audit_anchor_exports')
        .insert({
          latest_sequence_no: anchor.latestSequenceNo,
          latest_entry_hash: anchor.latestEntryHash,
          anchor_digest: anchor.anchorDigest,
          destination_host: delivery.destinationHost,
          delivery_status: delivery.deliveryStatus,
          http_status: delivery.httpStatus,
          error_message: delivery.errorMessage,
          triggered_by_admin_id: authResult.actor.account.id,
        });

      if (delivery.deliveryStatus === 'failed') {
        logger.error('External audit anchor delivery failed', {
          destinationHost: delivery.destinationHost,
          httpStatus: delivery.httpStatus,
          reason: delivery.errorMessage,
        });
        await logSanitizedAuthEvent(supabaseAdmin, {
          eventType: 'audit_anchor_delivery_failed',
          severity: 'critical',
          outcome: 'failure',
          actorUserId: authResult.actor.account.user_id,
          actorEmail: authResult.actor.account.admin_email,
          reasonCode: 'ANCHOR_DELIVERY_FAILED',
          metadata: {
            destinationHost: delivery.destinationHost,
            httpStatus: delivery.httpStatus,
          },
        });
      }

      return res.status(delivery.deliveryStatus === 'failed' ? 502 : 200).json({
        ok: delivery.deliveryStatus !== 'failed',
        data: {
          verification,
          deliveryStatus: delivery.deliveryStatus,
          httpStatus: delivery.httpStatus,
          destinationHost: delivery.destinationHost,
          errorMessage: delivery.errorMessage,
          externalAnchor: anchor,
        },
      });
    } catch {
      return sendSafeServerError(res, 500, 'AUDIT_ANCHOR_ERROR');
    }
  });

  app.post('/api/admin/iam/provision', limiters.adminProvision, async (req, res) => {
    try {
      const store = resolveServerSupabaseStore();
      if (!store) return sendNotConfigured(res);

      const authGate = await authenticateAdminActor(
        store,
        req.get('authorization'),
        extractRequestContext(req),
        { requireMfa: requireAdminMfa, requireRecentReauth: requireAdminMfa }
      );
      if (!authGate.ok) {
        return res.status(authGate.response.status).json(authGate.response.body);
      }

      const result = await provisionAdminAccount(
        store,
        req.get('authorization'),
        req.body ?? {},
        extractRequestContext(req)
      );
      return res.status(result.status).json(result.body);
    } catch {
      return sendSafeServerError(res, 500, 'PROVISION_ERROR');
    }
  });

  app.patch('/api/admin/iam/permissions', limiters.adminOps, async (req, res) => {
    try {
      const store = resolveServerSupabaseStore();
      if (!store) return sendNotConfigured(res);

      const authGate = await authenticateAdminActor(
        store,
        req.get('authorization'),
        extractRequestContext(req),
        { requireMfa: requireAdminMfa, requireRecentReauth: requireAdminMfa }
      );
      if (!authGate.ok) {
        return res.status(authGate.response.status).json(authGate.response.body);
      }

      const result = await updateAdminPermissions(
        store,
        req.get('authorization'),
        req.body ?? {},
        extractRequestContext(req)
      );
      return res.status(result.status).json(result.body);
    } catch {
      return sendSafeServerError(res, 500, 'PERMISSIONS_UPDATE_ERROR');
    }
  });

  app.post('/api/admin/iam/status', limiters.adminOps, async (req, res) => {
    try {
      const store = resolveServerSupabaseStore();
      if (!store) return sendNotConfigured(res);

      const authGate = await authenticateAdminActor(
        store,
        req.get('authorization'),
        extractRequestContext(req),
        { requireMfa: requireAdminMfa, requireRecentReauth: requireAdminMfa }
      );
      if (!authGate.ok) {
        return res.status(authGate.response.status).json(authGate.response.body);
      }

      const result = await updateAdminStatus(
        store,
        req.get('authorization'),
        req.body ?? {},
        extractRequestContext(req)
      );
      return res.status(result.status).json(result.body);
    } catch {
      return sendSafeServerError(res, 500, 'STATUS_UPDATE_ERROR');
    }
  });

  // ---------------------------------------------------------------------------
  // ROLE APPROVAL REVIEW (Owner / Business Partner approval governance)
  // ---------------------------------------------------------------------------
  app.post('/api/admin/roles/review', limiters.adminOps, async (req, res) => {
    try {
      const supabaseAdmin = createServerSupabaseClient();
      const store = supabaseAdmin ? createSupabaseAdminIamStore(supabaseAdmin as never) : null;
      if (!supabaseAdmin || !store) return sendNotConfigured(res);

      const authResult = await authenticateAdminActor(
        store,
        req.get('authorization'),
        extractRequestContext(req),
        { requireMfa: requireAdminMfa }
      );
      if (!authResult.ok) {
        return res.status(authResult.response.status).json(authResult.response.body);
      }

      const requestId = String(req.body?.requestId ?? '').trim();
      const decision = String(req.body?.decision ?? '').trim();
      const notes = typeof req.body?.notes === 'string' ? req.body.notes.trim().slice(0, 500) : null;
      if (!requestId || !['approve', 'reject', 'revoke'].includes(decision)) {
        return res.status(400).json({ ok: false, error: { code: 'INVALID_REQUEST', message: 'Valid requestId and decision (approve|reject|revoke) are required.' } });
      }

      const nextStatus = decision === 'approve' ? 'approved' : decision === 'revoke' ? 'revoked' : 'rejected';
      const { data: reqRow } = await (supabaseAdmin as never as {
        from: (t: string) => {
          update: (v: Record<string, unknown>) => {
            eq: (k: string, v: string) => {
              select: (c: string) => { single: () => Promise<{ data: { user_id: string; requested_role: string } | null; error: unknown }> };
            };
          };
        };
      })
        .from('role_approval_requests')
        .update({
          status: nextStatus,
          reviewed_by_admin_id: authResult.actor.account.id,
          reviewed_at: new Date().toISOString(),
          review_notes: notes,
        })
        .eq('id', requestId)
        .select('user_id, requested_role')
        .single();

      if (!reqRow) {
        return res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Role approval request not found.' } });
      }

      const approvedRole = reqRow.requested_role as 'individual_owner' | 'business_partner';
      if (decision === 'approve') {
        await supabaseAdmin
          .from('user_roles')
          .upsert(
            { user_id: reqRow.user_id, role: approvedRole },
            { onConflict: 'user_id,role' }
          );
      } else if (decision === 'revoke') {
        await supabaseAdmin
          .from('user_roles')
          .delete()
          .eq('user_id', reqRow.user_id)
          .eq('role', approvedRole);
      }

      return res.json({ ok: true, data: { requestId, status: nextStatus } });
    } catch {
      return sendSafeServerError(res, 500, 'ROLE_REVIEW_ERROR');
    }
  });

  // ---------------------------------------------------------------------------
  // MACHINE & PARTNER IDENTITY REGISTRY (Scoped, non-admin, revocable)
  // ---------------------------------------------------------------------------
  app.get('/api/admin/machine-identities', limiters.adminOps, async (req, res) => {
    try {
      const supabaseAdmin = createServerSupabaseClient();
      const store = supabaseAdmin ? createSupabaseAdminIamStore(supabaseAdmin as never) : null;
      if (!supabaseAdmin || !store) return sendNotConfigured(res);

      const authResult = await authenticateAdminActor(
        store,
        req.get('authorization'),
        extractRequestContext(req),
        { requireMfa: requireAdminMfa }
      );
      if (!authResult.ok) {
        return res.status(authResult.response.status).json(authResult.response.body);
      }

      const { data, error } = await (supabaseAdmin as never as {
        from: (t: string) => {
          select: (c: string) => {
            order: (k: string, opts: { ascending: boolean }) => Promise<{ data: Array<Record<string, unknown>> | null; error: unknown }>;
          };
        };
      })
        .from('machine_identities')
        // Strictly omit credential_hash and credential_salt
        .select('id, facility_id, identity_name, identity_type, client_id, allowed_scopes, status, key_version, expires_at, rotated_at, revoked_at, last_used_at, created_at')
        .order('created_at', { ascending: false });

      if (error) {
        return sendSafeServerError(res, 500, 'MACHINE_LIST_FAILED');
      }

      return res.json({ ok: true, data: { identities: data ?? [] } });
    } catch {
      return sendSafeServerError(res, 500, 'MACHINE_LIST_ERROR');
    }
  });

  app.post('/api/admin/machine-identities', limiters.adminProvision, async (req, res) => {
    try {
      const supabaseAdmin = createServerSupabaseClient();
      const store = supabaseAdmin ? createSupabaseAdminIamStore(supabaseAdmin as never) : null;
      if (!supabaseAdmin || !store) return sendNotConfigured(res);

      const authResult = await authenticateAdminActor(
        store,
        req.get('authorization'),
        extractRequestContext(req),
        { requireMfa: requireAdminMfa, requireRecentReauth: requireAdminMfa }
      );
      if (!authResult.ok) {
        return res.status(authResult.response.status).json(authResult.response.body);
      }

      const identityType = String(req.body?.identityType ?? '').trim() as MachineIdentityType;
      const validTypes: MachineIdentityType[] = ['anpr_camera', 'boom_barrier', 'ev_charger', 'partner_api', 'edge_gateway'];
      if (!validTypes.includes(identityType)) {
        return res.status(400).json({ ok: false, error: { code: 'INVALID_IDENTITY_TYPE', message: 'Invalid machine identity type.' } });
      }

      const scopeCheck = validateMachineScopes(Array.isArray(req.body?.allowedScopes) ? req.body.allowedScopes : []);
      if (!scopeCheck.ok) {
        return res.status(400).json({ ok: false, error: { code: 'INVALID_SCOPES', message: scopeCheck.errorMessage } });
      }

      const facilityId = typeof req.body?.facilityId === 'string' && req.body.facilityId.trim() ? req.body.facilityId.trim() : null;
      const provisioned = generateMachineCredential(identityType, 1);
      const { data: inserted, error } = await (supabaseAdmin as never as {
        from: (t: string) => {
          insert: (v: Record<string, unknown>) => {
            select: (c: string) => { single: () => Promise<{ data: { id: string } | null; error: { message: string } | null }> };
          };
        };
      })
        .from('machine_identities')
        .insert({
          facility_id: facilityId,
          identity_name: String(req.body?.identityName ?? identityType).trim().slice(0, 120),
          identity_type: identityType,
          client_id: provisioned.clientId,
          credential_hash: provisioned.credentialHash,
          credential_salt: provisioned.credentialSalt,
          allowed_scopes: scopeCheck.normalized,
          status: 'active',
          key_version: provisioned.keyVersion,
          expires_at: typeof req.body?.expiresAt === 'string' ? req.body.expiresAt : null,
          created_by_admin_id: authResult.actor.account.id,
        })
        .select('id')
        .single();

      if (error || !inserted) {
        return sendSafeServerError(res, 500, 'MACHINE_PROVISION_FAILED');
      }

      await logMachineAuditEvent(supabaseAdmin, {
        machineIdentityId: inserted.id,
        clientId: provisioned.clientId,
        facilityId,
        action: 'machine_provisioned',
        outcome: 'success',
        clientIp: extractSafeClientIp(req),
        details: { identityType, allowedScopes: scopeCheck.normalized, keyVersion: provisioned.keyVersion },
      });

      return res.status(201).json({
        ok: true,
        data: {
          id: inserted.id,
          clientId: provisioned.clientId,
          clientSecret: provisioned.rawSecret,
          keyVersion: provisioned.keyVersion,
          allowedScopes: scopeCheck.normalized,
          warning: 'Store this machine secret securely. It will not be displayed again.',
        },
      });
    } catch {
      return sendSafeServerError(res, 500, 'MACHINE_IDENTITY_ERROR');
    }
  });

  app.post('/api/admin/machine-identities/:id/rotate', limiters.adminProvision, async (req, res) => {
    try {
      const supabaseAdmin = createServerSupabaseClient();
      const store = supabaseAdmin ? createSupabaseAdminIamStore(supabaseAdmin as never) : null;
      if (!supabaseAdmin || !store) return sendNotConfigured(res);

      const authResult = await authenticateAdminActor(
        store,
        req.get('authorization'),
        extractRequestContext(req),
        { requireMfa: requireAdminMfa, requireRecentReauth: requireAdminMfa }
      );
      if (!authResult.ok) {
        return res.status(authResult.response.status).json(authResult.response.body);
      }

      const identityId = String(req.params.id ?? '').trim();
      const { data: existing } = await (supabaseAdmin as never as {
        from: (t: string) => {
          select: (c: string) => { eq: (k: string, v: string) => { maybeSingle: () => Promise<{ data: Record<string, unknown> | null }> } };
        };
      })
        .from('machine_identities')
        .select('id, facility_id, client_id, identity_type, status, key_version')
        .eq('id', identityId)
        .maybeSingle();

      if (!existing) {
        return res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Machine identity not found.' } });
      }
      if (existing.status === 'revoked') {
        return res.status(409).json({ ok: false, error: { code: 'MACHINE_REVOKED', message: 'Revoked machine identities cannot be rotated.' } });
      }

      const nextVersion = Number(existing.key_version ?? 1) + 1;
      const rotated = generateMachineCredential(existing.identity_type as MachineIdentityType, nextVersion);
      const { error } = await (supabaseAdmin as never as {
        from: (t: string) => {
          update: (v: Record<string, unknown>) => { eq: (k: string, v: string) => Promise<{ error: unknown }> };
        };
      })
        .from('machine_identities')
        .update({
          credential_hash: rotated.credentialHash,
          credential_salt: rotated.credentialSalt,
          key_version: nextVersion,
          rotated_at: new Date().toISOString(),
        })
        .eq('id', identityId);

      if (error) {
        return sendSafeServerError(res, 500, 'MACHINE_ROTATE_FAILED');
      }

      await logMachineAuditEvent(supabaseAdmin, {
        machineIdentityId: identityId,
        clientId: String(existing.client_id),
        facilityId: (existing.facility_id as string | null) ?? null,
        action: 'machine_rotated',
        outcome: 'success',
        clientIp: extractSafeClientIp(req),
        details: { keyVersion: nextVersion },
      });

      return res.json({
        ok: true,
        data: {
          id: identityId,
          clientId: String(existing.client_id),
          clientSecret: rotated.rawSecret,
          keyVersion: nextVersion,
          warning: 'Previous machine credential is now invalid. Store this rotated secret securely.',
        },
      });
    } catch {
      return sendSafeServerError(res, 500, 'MACHINE_ROTATE_ERROR');
    }
  });

  app.post('/api/admin/machine-identities/:id/revoke', limiters.adminOps, async (req, res) => {
    try {
      const supabaseAdmin = createServerSupabaseClient();
      const store = supabaseAdmin ? createSupabaseAdminIamStore(supabaseAdmin as never) : null;
      if (!supabaseAdmin || !store) return sendNotConfigured(res);

      const authResult = await authenticateAdminActor(
        store,
        req.get('authorization'),
        extractRequestContext(req),
        { requireMfa: requireAdminMfa, requireRecentReauth: requireAdminMfa }
      );
      if (!authResult.ok) {
        return res.status(authResult.response.status).json(authResult.response.body);
      }

      const identityId = String(req.params.id ?? '').trim();
      const { data: revoked, error } = await (supabaseAdmin as never as {
        from: (t: string) => {
          update: (v: Record<string, unknown>) => {
            eq: (k: string, v: string) => {
              select: (c: string) => { maybeSingle: () => Promise<{ data: { id: string; client_id: string; facility_id: string | null } | null; error: unknown }> };
            };
          };
        };
      })
        .from('machine_identities')
        .update({ status: 'revoked', revoked_at: new Date().toISOString() })
        .eq('id', identityId)
        .select('id, client_id, facility_id')
        .maybeSingle();

      if (error || !revoked) {
        return res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Machine identity not found.' } });
      }

      await logMachineAuditEvent(supabaseAdmin, {
        machineIdentityId: revoked.id,
        clientId: revoked.client_id,
        facilityId: revoked.facility_id,
        action: 'machine_revoked',
        outcome: 'success',
        clientIp: extractSafeClientIp(req),
      });

      return res.json({ ok: true, data: { id: identityId, status: 'revoked' } });
    } catch {
      return sendSafeServerError(res, 500, 'MACHINE_REVOKE_ERROR');
    }
  });

  const isProd = process.env.NODE_ENV === 'production';
  const distDir = resolve(process.cwd(), 'dist');

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else if (existsSync(distDir)) {
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(resolve(distDir, 'index.html'));
    });
  }

  const port = Number(process.env.PORT) || 3000;
  const httpServer = app.listen(port, '0.0.0.0', () => {
    logger.info('server_started', { port, isProduction: isProd, adminMfaEnforced: requireAdminMfa });
  });
  httpServer.requestTimeout = requestTimeoutMs + 5_000;
  httpServer.headersTimeout = Math.min(20_000, requestTimeoutMs + 6_000);
  httpServer.keepAliveTimeout = 65_000;

  let shuttingDown = false;
  const gracefulShutdown = (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info('shutdown_initiated', { signal });
    const forceTimer = setTimeout(() => {
      logger.warn('shutdown_forced_exit', { signal });
      process.exit(1);
    }, 10_000);
    forceTimer.unref?.();
    httpServer.close(() => {
      clearTimeout(forceTimer);
      logger.info('shutdown_complete', { signal });
      process.exit(0);
    });
  };
  process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
  process.on('SIGINT', () => gracefulShutdown('SIGINT'));
}

void startServer();
