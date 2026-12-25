import { LogOut, ShieldAlert } from 'lucide-react';
import { Navigate, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '@/src/app/AuthContext';
import { Alert, Button, Card, Container, LoadingState } from '@/src/components';
import {
  hasAdminPermission,
  type AdminPermission,
} from '@/src/constants/permissions';
import {
  ADMIN_ROUTES,
  AUTH_ROUTES,
  PUBLIC_ROUTES,
} from '@/src/constants/routes';
import type { UserRole } from '@/src/types/account';
import type { RouteAccessLevel, UserRoleNamespace } from '@/src/types/routing';

interface RouteGuardProps {
  accessLevel: RouteAccessLevel;
  namespace: UserRoleNamespace;
  requiredRole?: UserRole;
  requiredAdminPermission?: AdminPermission;
}

function formatBlockedReasonMessage(code: string): string {
  switch (code) {
    case 'ADMIN_ACCOUNT_SUSPENDED':
      return 'Your administrative account has been suspended by the Principal Admin. Access to all Admin Command Centre modules is locked.';
    case 'ADMIN_ACCOUNT_REVOKED':
      return 'Your administrative access has been permanently revoked. Please sign out.';
    case 'STALE_SESSION_REVOKED':
      return 'Your session is no longer valid because administrative privileges or status changed. Sign out and re-authenticate.';
    case 'IDENTITY_BOUNDARY_CONFLICT':
      return 'Identity boundary conflict detected: internal Admin accounts cannot hold external Driver, Owner, or Business Partner roles.';
    case 'ADMIN_ACCOUNT_PENDING_ACTIVATION':
      return 'Your administrative invite has not yet been activated.';
    default:
      return 'Your administrative session could not be verified by the IAM authority.';
  }
}

/**
 * Frontend route authorization boundary aligned with Supabase Auth, RLS,
 * and database-backed Admin IAM context.
 * Waits for Supabase session restoration (`authStatus === 'checking'`) before
 * redirecting protected routes, and enforces fail-closed role/permission checks.
 */
export function RouteGuard({
  accessLevel,
  namespace,
  requiredRole,
  requiredAdminPermission,
}: RouteGuardProps) {
  const location = useLocation();
  const navigate = useNavigate();
  const {
    authStatus,
    isAuthLoading,
    enabledRoles,
    isInternalAdmin,
    adminIamContext,
    adminAccessBlockedReason,
    signOut,
  } = useAuth();

  if (accessLevel === 'protected' && isAuthLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[var(--spotza-warm-white)] px-4">
        <div className="w-full max-w-md">
          <LoadingState label="Restoring your SPOTZA session..." />
        </div>
      </div>
    );
  }

  if (accessLevel === 'protected' && authStatus !== 'authenticated') {
    return (
      <Navigate
        to={AUTH_ROUTES.SIGN_IN}
        state={{ from: location.pathname }}
        replace
      />
    );
  }

  // Strict internal-admin vs external-user identity separation across namespaces
  if (
    isInternalAdmin &&
    namespace !== 'admin' &&
    namespace !== 'public'
  ) {
    return (
      <Container maxWidth="sm" className="py-16">
        <Card padding="lg">
          <div className="space-y-4">
            <Alert variant="error" title="Identity Separation Enforced (403)">
              Internal administrative accounts are strictly isolated from
              external Driver, Individual Owner, and Business Partner
              workspaces.
            </Alert>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="inline-flex items-center gap-1.5 text-xs text-[var(--spotza-text-secondary)]">
                <ShieldAlert className="h-4 w-4 text-[var(--spotza-emerald)]" />
                Enforced by Admin IAM Boundary
              </span>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => navigate(ADMIN_ROUTES.DASHBOARD)}
                >
                  Open Admin Command Centre
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  leftIcon={<LogOut className="h-4 w-4" />}
                  onClick={() => {
                    void signOut().then(() => navigate(AUTH_ROUTES.SIGN_IN));
                  }}
                >
                  Sign Out
                </Button>
              </div>
            </div>
          </div>
        </Card>
      </Container>
    );
  }

  if (
    accessLevel === 'protected' &&
    requiredRole === 'admin' &&
    adminAccessBlockedReason
  ) {
    return (
      <Container maxWidth="sm" className="py-16">
        <Card padding="lg">
          <div className="space-y-4">
            <Alert variant="error" title="Administrative Access Locked (403)">
              {formatBlockedReasonMessage(adminAccessBlockedReason)}
            </Alert>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="inline-flex items-center gap-1.5 text-xs text-[var(--spotza-text-secondary)]">
                <ShieldAlert className="h-4 w-4 text-[var(--spotza-emerald)]" />
                Code: {adminAccessBlockedReason}
              </span>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => navigate(PUBLIC_ROUTES.HOME)}
                >
                  Return Home
                </Button>
                <Button
                  variant="primary"
                  size="sm"
                  leftIcon={<LogOut className="h-4 w-4" />}
                  onClick={() => {
                    void signOut().then(() => navigate(AUTH_ROUTES.SIGN_IN));
                  }}
                >
                  Sign Out
                </Button>
              </div>
            </div>
          </div>
        </Card>
      </Container>
    );
  }

  if (
    accessLevel === 'protected' &&
    requiredRole &&
    !enabledRoles.includes(requiredRole)
  ) {
    return (
      <Container maxWidth="sm" className="py-16">
        <Card padding="lg">
          <div className="space-y-4">
            <Alert variant="error" title="Restricted Access (403)">
              This area requires the <strong>{requiredRole}</strong> role,
              which can only be granted by an authorized administrator.
            </Alert>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="inline-flex items-center gap-1.5 text-xs text-[var(--spotza-text-secondary)]">
                <ShieldAlert className="h-4 w-4 text-[var(--spotza-emerald)]" />
                Enforced by PostgreSQL RLS
              </span>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => navigate(PUBLIC_ROUTES.HOME)}
                >
                  Return Home
                </Button>
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => navigate(AUTH_ROUTES.ROLE_SELECTION)}
                >
                  Return to Role Selection
                </Button>
              </div>
            </div>
          </div>
        </Card>
      </Container>
    );
  }

  if (
    accessLevel === 'protected' &&
    requiredRole === 'admin' &&
    requiredAdminPermission
  ) {
    if (!hasAdminPermission(adminIamContext, requiredAdminPermission)) {
      return (
        <Container maxWidth="sm" className="py-16">
          <Card padding="lg">
            <div className="space-y-4">
              <Alert variant="error" title="Permission Restricted (403)">
                Your administrative tier (
                <strong>{adminIamContext.tierLabel ?? 'Restricted'}</strong>) does
                not hold the <strong>{requiredAdminPermission}</strong>{' '}
                permission required for this section.
              </Alert>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <span className="inline-flex items-center gap-1.5 text-xs text-[var(--spotza-text-secondary)]">
                  <ShieldAlert className="h-4 w-4 text-[var(--spotza-emerald)]" />
                  Enforced by Admin Hierarchy &amp; RLS
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => navigate(ADMIN_ROUTES.DASHBOARD)}
                  >
                    Admin Overview
                  </Button>
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={() => navigate(PUBLIC_ROUTES.HOME)}
                  >
                    Return Home
                  </Button>
                </div>
              </div>
            </div>
          </Card>
        </Container>
      );
    }
  }

  return <Outlet />;
}

