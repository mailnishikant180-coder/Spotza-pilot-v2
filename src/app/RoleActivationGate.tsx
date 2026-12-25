import { useState, type ReactNode } from 'react';
import { ArrowLeftRight, ShieldAlert } from 'lucide-react';
import { useAuth } from '@/src/app/AuthContext';
import { RoleSwitcherModal } from '@/src/app/RoleSwitcherModal';
import { Alert, Badge, Button, Card, Container } from '@/src/components';
import type { UserRole } from '@/src/types/account';

interface RoleActivationGateProps {
  requiredRole: Exclude<UserRole, 'driver' | 'admin'>;
  roleTitle: string;
  children: ReactNode;
}

/**
 * Ensures an Individual Owner or Business Partner role is enabled on the account
 * before rendering the role workspace. In live Supabase mode, persists the role
 * via `user_roles` RLS without creating a separate account or logging out.
 */
export function RoleActivationGate({
  requiredRole,
  roleTitle,
  children,
}: RoleActivationGateProps) {
  const {
    account,
    enabledRoles,
    pendingRoleRequests,
    isLiveBackend,
    enableAccountRole,
    requestRoleActivation,
  } = useAuth();
  const [isRoleModalOpen, setIsRoleModalOpen] = useState(false);
  const [isActivating, setIsActivating] = useState(false);
  const [activationError, setActivationError] = useState<string | null>(null);

  if (enabledRoles.includes(requiredRole)) {
    return <>{children}</>;
  }

  const isPending = pendingRoleRequests.includes(requiredRole);

  const handleActivate = async () => {
    setActivationError(null);
    if (!isLiveBackend) {
      requestRoleActivation(requiredRole);
      return;
    }
    setIsActivating(true);
    const res = await enableAccountRole(requiredRole);
    setIsActivating(false);
    if (!res.ok) {
      setActivationError(res.error.message);
    }
  };

  return (
    <Container maxWidth="md" className="space-y-6 py-10">
      <Alert variant="warning" title={`${roleTitle} Role Not Enabled Yet`}>
        Your account ({account?.accountId ?? 'pending'}) has not activated the{' '}
        {roleTitle} role yet. Activate it under your single SPOTZA account
        without creating a duplicate account.
      </Alert>

      {activationError && (
        <Alert variant="error" title="Could Not Enable Role">
          {activationError}
        </Alert>
      )}

      <Card
        padding="lg"
        header={
          <div className="flex items-center justify-between gap-2">
            <h1 className="text-xl font-extrabold text-[var(--spotza-deep-forest)]">
              Enable {roleTitle} Role
            </h1>
            <Badge variant={isPending ? 'warning' : 'default'} showIcon={false}>
              {isPending ? 'Activation Requested' : 'Not Enabled'}
            </Badge>
          </div>
        }
        footer={
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Button
              variant="outline"
              size="sm"
              leftIcon={
                <ArrowLeftRight className="h-4 w-4 text-[var(--spotza-emerald)]" />
              }
              onClick={() => setIsRoleModalOpen(true)}
            >
              Switch Role
            </Button>
            <Button
              variant="primary"
              size="md"
              isLoading={isActivating}
              disabled={!isLiveBackend && isPending}
              onClick={() => void handleActivate()}
            >
              {isLiveBackend
                ? `Enable ${roleTitle} Role`
                : isPending
                  ? 'Activation Request Prepared (Demo Mode)'
                  : `Request ${roleTitle} Role`}
            </Button>
          </div>
        }
      >
        <div className="space-y-3 text-sm text-[var(--spotza-text-secondary)]">
          <p>
            One SPOTZA customer account supports Driver, Individual Owner, and
            Business Partner roles without creating separate accounts.
          </p>
          <p className="inline-flex items-center gap-2 text-xs">
            <ShieldAlert
              className="h-4 w-4 shrink-0 text-[var(--spotza-emerald)]"
              aria-hidden="true"
            />
            {isLiveBackend
              ? 'Enabling adds this role to your account permissions in PostgreSQL (user_roles).'
              : 'Demo preview mode: connect Supabase credentials to persist role assignments.'}
          </p>
        </div>
      </Card>

      <RoleSwitcherModal
        isOpen={isRoleModalOpen}
        onClose={() => setIsRoleModalOpen(false)}
      />
    </Container>
  );
}
