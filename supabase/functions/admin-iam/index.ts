/**
 * SPOTZA — Supabase Edge Function: Principal Admin IAM & Provisioning
 * Deploy with: `supabase functions deploy admin-iam`
 *
 * Uses the EXACT shared canonical IAM core (`../../../server/adminIamCore.ts`) and
 * shared Supabase store (`../../../server/supabaseAdminStore.ts`) so Edge and Express
 * enforce identical identity isolation, bounded delegation, session revocation,
 * and audit logging rules.
 */
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import {
  authenticateAdminActor,
  bootstrapPrincipalAdmin,
  getAdminAuditLogs,
  getAdminDirectory,
  provisionAdminAccount,
  updateAdminPermissions,
  updateAdminStatus,
} from '../../../server/adminIamCore.ts';
import { createSupabaseAdminIamStore } from '../../../server/supabaseAdminStore.ts';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? '';
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const PRINCIPAL_ADMIN_EMAIL =
  (Deno.env.get('SPOTZA_PRINCIPAL_ADMIN_EMAIL') ?? '').trim().toLowerCase() || null;
const BOOTSTRAP_SECRET =
  (Deno.env.get('SPOTZA_BOOTSTRAP_SECRET') ?? '').trim() || null;

function resolveAllowedOrigin(req: Request): string {
  const configured = (Deno.env.get('SPOTZA_ALLOWED_ORIGINS') ?? '')
    .split(',')
    .map((o) => o.trim())
    .filter((o) => o.length > 0 && o !== '*');
  const requestOrigin = req.headers.get('origin')?.trim() ?? '';

  if (configured.length === 0) {
    if (requestOrigin && SUPABASE_URL && requestOrigin === new URL(SUPABASE_URL).origin) {
      return requestOrigin;
    }
    return 'null';
  }

  if (requestOrigin && configured.includes(requestOrigin)) {
    return requestOrigin;
  }
  return 'null';
}

function buildCorsHeaders(req: Request): Record<string, string> {
  return {
    'Access-Control-Allow-Origin': resolveAllowedOrigin(req),
    Vary: 'Origin',
    'Access-Control-Allow-Headers':
      'authorization, x-client-info, apikey, content-type, x-spotza-bootstrap-secret',
    'Access-Control-Allow-Methods': 'GET, POST, PATCH, OPTIONS',
  };
}

function jsonResponse(req: Request, status: number, payload: unknown) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { ...buildCorsHeaders(req), 'Content-Type': 'application/json' },
  });
}

function extractRequestContext(req: Request): Record<string, unknown> {
  return {
    runtime: 'supabase-edge',
    method: req.method,
    path: new URL(req.url).pathname,
    userAgent: req.headers.get('user-agent') ?? 'unknown',
    forwardedFor: req.headers.get('x-forwarded-for') ?? 'unknown',
  };
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: buildCorsHeaders(req) });
  }

  if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
    return jsonResponse(req, 503, {
      ok: false,
      error: {
        code: 'SERVER_SUPABASE_NOT_CONFIGURED',
        message: 'Supabase Edge Function server secrets are missing.',
      },
    });
  }

  const supabaseAdmin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const store = createSupabaseAdminIamStore(
    supabaseAdmin as unknown as Parameters<typeof createSupabaseAdminIamStore>[0]
  );

  const url = new URL(req.url);
  const action = url.pathname.split('/').filter(Boolean).pop() ?? '';
  const authHeader = req.headers.get('authorization') ?? undefined;
  const ctx = extractRequestContext(req);

  try {
    if (action === 'bootstrap' && req.method === 'POST') {
      const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
      const result = await bootstrapPrincipalAdmin(
        store,
        {
          principalAdminEmail: PRINCIPAL_ADMIN_EMAIL,
          bootstrapSecret: BOOTSTRAP_SECRET,
        },
        {
          authorizationHeader: authHeader,
          bootstrapSecretHeader:
            req.headers.get('x-spotza-bootstrap-secret') ?? undefined,
          fullName:
            typeof body.fullName === 'string' ? body.fullName : undefined,
          requestContext: ctx,
        }
      );
      return jsonResponse(req, result.status, result.body);
    }

    const requireMfa = (Deno.env.get('SPOTZA_REQUIRE_ADMIN_MFA') ?? 'true').toLowerCase() !== 'false';

    if (action === 'context' && req.method === 'GET') {
      const authResult = await authenticateAdminActor(store, authHeader, ctx, { requireMfa });
      if (!authResult.ok) {
        return jsonResponse(req, authResult.response.status, authResult.response.body);
      }
      return jsonResponse(req, 200, {
        ok: true,
        data: {
          account: authResult.actor.account,
          assignments: authResult.actor.assignments,
        },
      });
    }

    if (action === 'directory' && req.method === 'GET') {
      const authResult = await authenticateAdminActor(store, authHeader, ctx, { requireMfa });
      if (!authResult.ok) {
        return jsonResponse(req, authResult.response.status, authResult.response.body);
      }
      const result = await getAdminDirectory(store, authHeader);
      return jsonResponse(req, result.status, result.body);
    }

    if (action === 'audit-logs' && req.method === 'GET') {
      const authResult = await authenticateAdminActor(store, authHeader, ctx, { requireMfa });
      if (!authResult.ok) {
        return jsonResponse(req, authResult.response.status, authResult.response.body);
      }
      const actionType = url.searchParams.get('actionType') ?? undefined;
      const rawLimit = Number(url.searchParams.get('limit') ?? '100');
      const result = await getAdminAuditLogs(store, authHeader, {
        actionType,
        limit: Number.isFinite(rawLimit) ? rawLimit : 100,
      });
      return jsonResponse(req, result.status, result.body);
    }

    if (action === 'provision' && req.method === 'POST') {
      const authResult = await authenticateAdminActor(store, authHeader, ctx, {
        requireMfa,
        requireRecentReauth: requireMfa,
      });
      if (!authResult.ok) {
        return jsonResponse(req, authResult.response.status, authResult.response.body);
      }
      const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
      const result = await provisionAdminAccount(store, authHeader, body, ctx);
      return jsonResponse(req, result.status, result.body);
    }

    if (action === 'permissions' && req.method === 'PATCH') {
      const authResult = await authenticateAdminActor(store, authHeader, ctx, {
        requireMfa,
        requireRecentReauth: requireMfa,
      });
      if (!authResult.ok) {
        return jsonResponse(req, authResult.response.status, authResult.response.body);
      }
      const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
      const result = await updateAdminPermissions(store, authHeader, body, ctx);
      return jsonResponse(req, result.status, result.body);
    }

    if (action === 'status' && req.method === 'POST') {
      const authResult = await authenticateAdminActor(store, authHeader, ctx, {
        requireMfa,
        requireRecentReauth: requireMfa,
      });
      if (!authResult.ok) {
        return jsonResponse(req, authResult.response.status, authResult.response.body);
      }
      const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
      const result = await updateAdminStatus(store, authHeader, body, ctx);
      return jsonResponse(req, result.status, result.body);
    }

    return jsonResponse(req, 404, {
      ok: false,
      error: {
        code: 'UNKNOWN_ENDPOINT',
        message: `Unsupported IAM action: ${action}`,
      },
    });
  } catch {
    return jsonResponse(req, 500, {
      ok: false,
      error: {
        code: 'INTERNAL_ERROR',
        message: 'An unexpected server error occurred. Please try again later.',
      },
    });
  }
});
