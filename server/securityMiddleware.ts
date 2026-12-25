import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import type { NextFunction, Request, RequestHandler, Response } from 'express';

export interface CorsEvaluation {
  allowed: boolean;
  origin: string | null;
}

const DEFAULT_DEV_ORIGINS = [
  'http://localhost:3000',
  'http://127.0.0.1:3000',
  'http://localhost:5173',
  'http://127.0.0.1:5173',
];

export function resolveTrustProxyConfig(
  envMap: Record<string, string | undefined> = process.env
): boolean | number | string {
  const raw = envMap.SPOTZA_TRUST_PROXY?.trim();
  if (!raw || raw.toLowerCase() === 'false' || raw === '0') {
    return false;
  }
  if (raw.toLowerCase() === 'true') {
    // Only trust a single upstream hop when explicitly set true; prefer numeric hop count or CIDR in prod.
    return 1;
  }
  const asNumber = Number(raw);
  if (Number.isInteger(asNumber) && asNumber >= 1 && asNumber <= 5) {
    return asNumber;
  }
  // Allow explicit subnet/CIDR strings such as "loopback" or "10.0.0.0/8"
  return raw;
}

export function resolveAllowedOrigins(
  envMap: Record<string, string | undefined> = process.env
): Set<string> {
  const isProd = (envMap.NODE_ENV || '').trim().toLowerCase() === 'production';
  const configured = (envMap.SPOTZA_ALLOWED_ORIGINS || '')
    .split(',')
    .map((o) => o.trim())
    .filter((o) => o.length > 0 && o !== '*');

  const set = new Set<string>(configured);
  if (envMap.APP_URL?.trim()) {
    try {
      set.add(new URL(envMap.APP_URL.trim()).origin);
    } catch {
      // Ignore malformed APP_URL
    }
  }
  if (!isProd) {
    for (const origin of DEFAULT_DEV_ORIGINS) {
      set.add(origin);
    }
  }
  return set;
}

export function evaluateCorsOrigin(
  requestOrigin: string | undefined,
  allowedOrigins: ReadonlySet<string>
): CorsEvaluation {
  if (!requestOrigin) {
    // Same-origin / non-browser server-to-server requests (e.g., webhooks, curl health checks)
    return { allowed: true, origin: null };
  }
  const normalized = requestOrigin.trim();
  if (allowedOrigins.has(normalized)) {
    return { allowed: true, origin: normalized };
  }
  return { allowed: false, origin: null };
}

export function createSecurityHeadersMiddleware(): RequestHandler {
  return helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        baseUri: ["'self'"],
        frameAncestors: ["'self'", 'https://aistudio.google.com', 'https://*.google.com'],
        objectSrc: ["'none'"],
        scriptSrc: ["'self'", "'unsafe-inline'", 'https://maps.googleapis.com'],
        styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
        fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
        imgSrc: ["'self'", 'data:', 'blob:', 'https://*.supabase.co', 'https://maps.gstatic.com', 'https://maps.googleapis.com'],
        connectSrc: [
          "'self'",
          'https://*.supabase.co',
          'wss://*.supabase.co',
          'https://maps.googleapis.com',
        ],
        formAction: ["'self'"],
        upgradeInsecureRequests: process.env.NODE_ENV === 'production' ? [] : null,
      },
    },
    crossOriginEmbedderPolicy: false,
    crossOriginOpenerPolicy: { policy: 'same-origin-allow-popups' },
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
    hsts: process.env.NODE_ENV === 'production' ? { maxAge: 31536000, includeSubDomains: true } : false,
  });
}

export function createApiCorsMiddleware(allowedOrigins: ReadonlySet<string>): RequestHandler {
  return (req: Request, res: Response, next: NextFunction): void => {
    const decision = evaluateCorsOrigin(req.get('origin'), allowedOrigins);

    if (!decision.allowed) {
      res.status(403).json({
        error: {
          code: 'CORS_ORIGIN_DENIED',
          message: 'Cross-origin request denied by server policy.',
        },
      });
      return;
    }

    if (decision.origin) {
      res.setHeader('Access-Control-Allow-Origin', decision.origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader(
        'Access-Control-Allow-Headers',
        'Authorization, Content-Type, X-Spotza-Request-Id, X-Spotza-Machine-Id, X-Spotza-Machine-Secret'
      );
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    }

    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }

    next();
  };
}

/**
 * Extracts client IP derived solely from Express's verified `req.ip`
 * (governed by `trust proxy`) instead of blindly reading raw `X-Forwarded-For`.
 */
export function extractSafeClientIp(req: Request): string {
  return req.ip || req.socket.remoteAddress || 'unknown';
}

function makeLimiter(params: {
  windowMs: number;
  limit: number;
  code: string;
  message: string;
}): RequestHandler {
  return rateLimit({
    windowMs: params.windowMs,
    limit: params.limit,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    validate: { xForwardedForHeader: false },
    handler: (_req, res) => {
      res.status(429).json({
        error: {
          code: params.code,
          message: params.message,
        },
      });
    },
  });
}

export function createEndpointRateLimiters() {
  return {
    authEvents: makeLimiter({
      windowMs: 15 * 60 * 1000,
      limit: 60,
      code: 'RATE_LIMITED_AUTH',
      message: 'Too many authentication requests. Please retry later.',
    }),
    mfaOps: makeLimiter({
      windowMs: 15 * 60 * 1000,
      limit: 15,
      code: 'RATE_LIMITED_MFA',
      message: 'Too many MFA verification attempts. Please retry later.',
    }),
    gateOtp: makeLimiter({
      windowMs: 15 * 60 * 1000,
      limit: 30,
      code: 'RATE_LIMITED_OTP',
      message: 'Too many gate OTP requests. Please retry later.',
    }),
    adminProvision: makeLimiter({
      windowMs: 15 * 60 * 1000,
      limit: 10,
      code: 'RATE_LIMITED_ADMIN_PROVISION',
      message: 'Too many privileged provisioning requests. Please retry later.',
    }),
    adminOps: makeLimiter({
      windowMs: 15 * 60 * 1000,
      limit: 120,
      code: 'RATE_LIMITED_ADMIN',
      message: 'Too many administrative requests. Please retry later.',
    }),
    // Generous burst cap so legitimate payment gateway retries are not prematurely dropped
    paymentWebhook: makeLimiter({
      windowMs: 60 * 1000,
      limit: 180,
      code: 'RATE_LIMITED_WEBHOOK',
      message: 'Webhook rate limit exceeded.',
    }),
  };
}

export function resolveRequestTimeoutMs(
  envMap: Record<string, string | undefined> = process.env
): number {
  const parsed = Number(envMap.SPOTZA_REQUEST_TIMEOUT_MS);
  if (Number.isFinite(parsed) && parsed >= 3_000 && parsed <= 60_000) {
    return Math.floor(parsed);
  }
  return 15_000;
}

export function createRequestTimeoutMiddleware(timeoutMs: number): RequestHandler {
  return (req: Request, res: Response, next: NextFunction): void => {
    const timer = setTimeout(() => {
      if (!res.headersSent) {
        res.status(504).json({
          ok: false,
          error: {
            code: 'REQUEST_TIMEOUT',
            message: 'Request exceeded server timeout.',
          },
        });
      }
      req.destroy();
    }, timeoutMs);
    timer.unref?.();
    res.on('finish', () => clearTimeout(timer));
    res.on('close', () => clearTimeout(timer));
    next();
  };
}

export interface StartupEnvValidationResult {
  ok: boolean;
  isProduction: boolean;
  errors: string[];
  warnings: string[];
}

export function validateServerStartupEnv(
  envMap: Record<string, string | undefined> = process.env
): StartupEnvValidationResult {
  const isProduction = (envMap.NODE_ENV || '').trim().toLowerCase() === 'production';
  const errors: string[] = [];
  const warnings: string[] = [];

  const supabaseUrl = (envMap.SUPABASE_URL || envMap.VITE_SUPABASE_URL || '').trim();
  const serviceRoleKey = (envMap.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  const gateOtpSecret = (envMap.GATE_OTP_HMAC_SECRET || '').trim();
  const allowedOrigins = (envMap.SPOTZA_ALLOWED_ORIGINS || '')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);

  if (isProduction) {
    if (!supabaseUrl || !supabaseUrl.startsWith('https://')) {
      errors.push('SUPABASE_URL (HTTPS) is required in production.');
    }
    if (!serviceRoleKey) {
      errors.push('SUPABASE_SERVICE_ROLE_KEY is required in production.');
    }
    if (gateOtpSecret.length < 32) {
      errors.push('GATE_OTP_HMAC_SECRET (minimum 32 characters) is required in production.');
    }
    if (allowedOrigins.length === 0) {
      errors.push('SPOTZA_ALLOWED_ORIGINS must specify explicit frontend origins in production.');
    } else if (allowedOrigins.some((o) => o === '*' || !o.startsWith('https://'))) {
      errors.push('SPOTZA_ALLOWED_ORIGINS must contain only non-wildcard HTTPS origins in production.');
    }
    if ((envMap.VITE_ALLOW_DEMO_MODE || '').trim().toLowerCase() === 'true') {
      errors.push('VITE_ALLOW_DEMO_MODE must not be true in production.');
    }
    if ((envMap.SPOTZA_REQUIRE_ADMIN_MFA || '').trim().toLowerCase() === 'false') {
      warnings.push('SPOTZA_REQUIRE_ADMIN_MFA=false is ignored in production; AAL2 remains enforced.');
    }
    if (!(envMap.SPOTZA_AUDIT_ANCHOR_WEBHOOK_URL || '').trim()) {
      warnings.push('SPOTZA_AUDIT_ANCHOR_WEBHOOK_URL is unset; external audit anchoring is disabled.');
    }
  } else {
    if (!supabaseUrl || !serviceRoleKey) {
      warnings.push('Server Supabase env vars unset; protected server routes will return 503.');
    }
    if (gateOtpSecret.length < 32) {
      warnings.push('GATE_OTP_HMAC_SECRET unset; using ephemeral in-memory dev secret.');
    }
  }

  return { ok: errors.length === 0, isProduction, errors, warnings };
}

export function sendSafeServerError(res: Response, status = 500, code = 'INTERNAL_ERROR'): void {
  res.status(status).json({
    error: {
      code,
      message:
        status >= 500
          ? 'An unexpected server error occurred. Please try again later.'
          : 'The request could not be completed.',
    },
  });
}
