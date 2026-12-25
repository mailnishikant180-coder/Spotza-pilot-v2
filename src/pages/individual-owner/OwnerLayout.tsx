import { useState } from 'react';
import { Outlet, useNavigate } from 'react-router-dom';
import { useAuth } from '@/src/app/AuthContext';
import { useRole } from '@/src/app/RoleContext';
import { RoleActivationGate } from '@/src/app/RoleActivationGate';
import { RoleSwitcherModal } from '@/src/app/RoleSwitcherModal';
import { DashboardSidebarShell } from '@/src/components';
import { OWNER_NAV_ITEMS } from '@/src/constants/navigation';
import { AUTH_ROUTES, OWNER_ROUTES } from '@/src/constants/routes';

export function OwnerLayout() {
  const navigate = useNavigate();
  const { authUser, customerProfile, signOut } = useAuth();
  const { resetRoleSessionForFreshLaunch } = useRole();
  const [isRoleModalOpen, setIsRoleModalOpen] = useState(false);

  const handleSignOut = async () => {
    resetRoleSessionForFreshLaunch();
    await signOut();
    navigate(AUTH_ROUTES.SIGN_IN);
  };

  return (
    <>
      <DashboardSidebarShell
        workspaceTitle="Owner Workspace"
        roleLabel="Individual Owner"
        navItems={OWNER_NAV_ITEMS}
        mobileQuickNavIds={[
          'owner-overview',
          'owner-facilities',
          'owner-bookings',
          'owner-earnings',
        ]}
        homePath={OWNER_ROUTES.DASHBOARD}
        profilePath={OWNER_ROUTES.PROFILE}
        userDisplayName={customerProfile?.fullName ?? 'Individual Owner'}
        userEmail={authUser?.email ?? undefined}
        onOpenRoleSwitcher={() => setIsRoleModalOpen(true)}
        onSignOut={handleSignOut}
      >
        <RoleActivationGate
          requiredRole="individual-owner"
          roleTitle="Individual Owner"
        >
          <Outlet />
        </RoleActivationGate>
      </DashboardSidebarShell>

      <RoleSwitcherModal
        isOpen={isRoleModalOpen}
        onClose={() => setIsRoleModalOpen(false)}
      />
    </>
  );
}
