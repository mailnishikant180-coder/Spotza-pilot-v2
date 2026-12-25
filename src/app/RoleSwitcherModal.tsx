import { useState } from 'react';
import { Building2, CarFront, Home, ShieldCheck } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '@/src/app/AuthContext';
import { useRole } from '@/src/app/RoleContext';
import { Alert, Badge, Button, Modal } from '@/src/components';
import {
  AUTH_ROUTES,
  DRIVER_ROUTES,
  ROUTE_NAMESPACES,
} from '@/src/constants/routes';
import type { UserRole } from '@/src/types/account';
import { cn } from '@/src/utils/cn';

export interface RoleSwitcherModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const BASE_ROLE_OPTIONS: ReadonlyArray<{
  role: Exclude<UserRole, 'admin'>;
  title: string;
  description: string;
  targetRoute: string;
  icon: typeof CarFront;
}> = [
  {
    role: 'driver',
    title: 'Driver',
    description: 'Find parking, manage saved vehicles, and preview bookings.',
    targetRoute: DRIVER_ROUTES.HOME,
    icon: CarFront,
  },
  {
    role: 'individual-owner',
    title: 'Individual Owner',
    description:
      'Manage residential or private parking spaces, bookings, and earnings.',
    targetRoute: ROUTE_NAMESPACES.INDIVIDUAL_OWNER,
    icon: Home,
  },
  {
    role: 'business-partner',
    title: 'Business Partner',
    description:
      'Manage multi-bay properties, commercial operations, and partner payouts.',
    targetRoute: ROUTE_NAMESPACES.BUSINESS_PARTNER,
    icon: Building2,
  },
];

export function RoleSwitcherModal({ isOpen, onClose }: RoleSwitcherModalProps) {
  const navigate = useNavigate();
  const {
    account,
    customerProfile,
    enabledRoles,
    pendingRoleRequests,
    isAuthenticated,
    isLiveBackend,
    isInternalAdmin,
    adminIamContext,
    enableAccountRole,
    requestRoleActivation,
  } = useAuth();
  const { activeRole, switchRole } = useRole();
  const [roleActionError, setRoleActionError] = useState<string | null>(null);
  const [activatingRole, setActivatingRole] = useState<UserRole | null>(null);

  const adminOption = {
    role: 'admin' as const,
    title: adminIamContext.tierLabel
      ? `Admin (${adminIamContext.tierLabel})`
      : 'Admin',
    description:
      'Operate inside the isolated SPOTZA Admin Command Centre according to your verified 4D permissions.',
    targetRoute: ROUTE_NAMESPACES.ADMIN,
    icon: ShieldCheck,
  };

  const visibleOptions = isInternalAdmin
    ? [adminOption]
    : enabledRoles.includes('admin')
      ? [...BASE_ROLE_OPTIONS, adminOption]
      : BASE_ROLE_OPTIONS;

  const handleSelectRole = async (role: UserRole, targetRoute: string) => {
    setRoleActionError(null);

    if (isInternalAdmin && role !== 'admin') {
      setRoleActionError(
        'Internal Admin identities are strictly separated from external Driver, Owner, and Partner accounts.'
      );
      return;
    }

    if (!isAuthenticated && role !== 'driver') {
      onClose();
      navigate(AUTH_ROUTES.SIGN_IN);
      return;
    }

    if (isAuthenticated && !enabledRoles.includes(role)) {
      if (role === 'admin') {
        setRoleActionError(
          'Admin privileges can only be assigned by an authorized administrator.'
        );
        return;
      }
      if (isLiveBackend && role !== 'driver') {
        setActivatingRole(role);
        const res = await enableAccountRole(role);
        setActivatingRole(null);
        if (!res.ok) {
          setRoleActionError(res.error.message);
          return;
        }
      } else {
        requestRoleActivation(role);
        return;
      }
    }

    switchRole(role);
    onClose();
    navigate(targetRoute);
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={isInternalAdmin ? 'Internal Admin Identity' : 'Switch SPOTZA Role'}
      description={
        isInternalAdmin
          ? 'Internal Admin identities are isolated from external Driver, Individual Owner, and Business Partner accounts.'
          : account
            ? `Single account (${customerProfile?.fullName ?? account.accountId}) — switching roles never signs you out.`
            : 'Switch between Driver, Individual Owner, and Business Partner.'
      }
      footer={
        <div className="flex w-full items-center justify-between gap-2">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              onClose();
              navigate(AUTH_ROUTES.ROLE_SELECTION);
            }}
          >
            Role Selection Screen
          </Button>
          <Button variant="outline" size="sm" onClick={onClose}>
            Close
          </Button>
        </div>
      }
    >
      <div className="space-y-3">
        {isInternalAdmin && (
          <Alert variant="info" title="Identity Separation Enforced">
            To use SPOTZA as a Driver, Individual Owner, or Business Partner,
            sign in with a separate external customer account.
          </Alert>
        )}

        {!isAuthenticated && (
          <Alert variant="warning" title="Sign In Required for Owner Roles">
            Protected Individual Owner and Business Partner dashboards require
            an active authenticated session.
          </Alert>
        )}

        {roleActionError && (
          <Alert variant="error" title="Role Switch Notice">
            {roleActionError}
          </Alert>
        )}

        {visibleOptions.map((option) => {
          const Icon = option.icon;
          const isCurrent = activeRole === option.role;
          const isEnabled =
            option.role === 'driver' || enabledRoles.includes(option.role);
          const isPending = pendingRoleRequests.includes(option.role);

          return (
            <button
              key={option.role}
              type="button"
              disabled={activatingRole === option.role}
              onClick={() => void handleSelectRole(option.role, option.targetRoute)}
              className={cn(
                'flex w-full items-start justify-between gap-3 rounded-xl border p-4 text-left transition-colors',
                'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--spotza-emerald)]',
                isCurrent
                  ? 'border-[var(--spotza-emerald)] bg-[var(--spotza-mint)]/55'
                  : 'border-[var(--spotza-border-subtle)] bg-[var(--spotza-white)] hover:border-[var(--spotza-emerald)]/50'
              )}
            >
              <div className="flex items-start gap-3">
                <span
                  aria-hidden="true"
                  className={cn(
                    'inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl',
                    isCurrent
                      ? 'bg-[var(--spotza-emerald)] text-[var(--spotza-deep-forest)]'
                      : 'bg-[var(--spotza-deep-forest)]/8 text-[var(--spotza-deep-forest)]'
                  )}
                >
                  <Icon className="h-5 w-5" />
                </span>
                <div>
                  <p className="text-sm font-bold text-[var(--spotza-deep-forest)]">
                    {option.title}
                  </p>
                  <p className="mt-0.5 text-xs text-[var(--spotza-text-secondary)]">
                    {isEnabled
                      ? option.description
                      : isPending
                        ? 'Activation request prepared for demo verification.'
                        : isLiveBackend
                          ? 'Tap to enable this role on your SPOTZA account.'
                          : 'Role not enabled yet — tap to prepare activation request.'}
                  </p>
                </div>
              </div>

              {isCurrent ? (
                <Badge variant="success" showIcon={false}>
                  Active
                </Badge>
              ) : isEnabled ? (
                <Badge variant="default" showIcon={false}>
                  Switch
                </Badge>
              ) : isPending ? (
                <Badge variant="warning" showIcon={false}>
                  Requested
                </Badge>
              ) : (
                <Badge variant="info" showIcon={false}>
                  {activatingRole === option.role ? 'Enabling...' : 'Enable'}
                </Badge>
              )}
            </button>
          );
        })}
      </div>
    </Modal>
  );
}
