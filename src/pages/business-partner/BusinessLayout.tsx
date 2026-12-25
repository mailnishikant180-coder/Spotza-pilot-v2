import { useState } from 'react';
import { Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '@/src/app/AuthContext';
import { useRole } from '@/src/app/RoleContext';
import { RoleActivationGate } from '@/src/app/RoleActivationGate';
import { RoleSwitcherModal } from '@/src/app/RoleSwitcherModal';
import { DashboardSidebarShell, OperatorFacilityProvider } from '@/src/components';
import { getOperatorNavItems } from '@/src/constants/navigation';
import {
  AUTH_ROUTES,
  BUSINESS_ROUTES,
  ROUTE_NAMESPACES,
} from '@/src/constants/routes';

export function BusinessLayout() {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const { authUser, customerProfile, signOut } = useAuth();
  const { resetRoleSessionForFreshLaunch } = useRole();
  const [isRoleModalOpen, setIsRoleModalOpen] = useState(false);

  const isBusinessAlias = pathname.startsWith(ROUTE_NAMESPACES.BUSINESS_ALIAS);
  const homePath = isBusinessAlias
    ? BUSINESS_ROUTES.ALIAS_DASHBOARD
    : BUSINESS_ROUTES.DASHBOARD;
  const profilePath = isBusinessAlias
    ? BUSINESS_ROUTES.ALIAS_PROFILE
    : BUSINESS_ROUTES.PROFILE;

  const navItems = getOperatorNavItems(isBusinessAlias);

  const handleSignOut = async () => {
    resetRoleSessionForFreshLaunch();
    await signOut();
    navigate(AUTH_ROUTES.SIGN_IN);
  };

  return (
    <>
      <DashboardSidebarShell
        workspaceTitle="Operator Console"
        roleLabel="Operator / Business Partner"
        navItems={navItems}
        mobileQuickNavIds={[
          'operator-overview',
          'operator-facilities',
          'operator-bookings',
          'operator-earnings',
        ]}
        homePath={homePath}
        profilePath={profilePath}
        userDisplayName={customerProfile?.fullName ?? 'Operator'}
        userEmail={authUser?.email ?? undefined}
        onOpenRoleSwitcher={() => setIsRoleModalOpen(true)}
        onSignOut={handleSignOut}
      >
        <RoleActivationGate
          requiredRole="business-partner"
          roleTitle="Business Partner"
        >
          <OperatorFacilityProvider>
            <Outlet />
          </OperatorFacilityProvider>
        </RoleActivationGate>
      </DashboardSidebarShell>

      <RoleSwitcherModal
        isOpen={isRoleModalOpen}
        onClose={() => setIsRoleModalOpen(false)}
      />
    </>
  );
}
