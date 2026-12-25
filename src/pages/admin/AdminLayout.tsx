import { useState } from 'react';
import { Outlet, useNavigate } from 'react-router-dom';
import { useAuth } from '@/src/app/AuthContext';
import { useRole } from '@/src/app/RoleContext';
import { RoleSwitcherModal } from '@/src/app/RoleSwitcherModal';
import { DashboardSidebarShell } from '@/src/components';
import { ADMIN_NAV_ITEMS } from '@/src/constants/navigation';
import { hasAdminPermission } from '@/src/constants/permissions';
import { ADMIN_ROUTES, AUTH_ROUTES } from '@/src/constants/routes';

export function AdminLayout() {
  const navigate = useNavigate();
  const { authUser, adminIamAccount, adminIamContext, isLiveBackend, signOut } =
    useAuth();
  const { resetRoleSessionForFreshLaunch } = useRole();
  const [isRoleModalOpen, setIsRoleModalOpen] = useState(false);

  const visibleNavItems = ADMIN_NAV_ITEMS.filter((item) =>
    hasAdminPermission(adminIamContext, item.requiredPermission)
  );

  const handleSignOut = async () => {
    resetRoleSessionForFreshLaunch();
    await signOut();
    navigate(AUTH_ROUTES.SIGN_IN);
  };

  return (
    <>
      <DashboardSidebarShell
        workspaceTitle="Admin Command Centre"
        roleLabel={adminIamContext.tierLabel ?? 'Admin'}
        statusText={
          isLiveBackend
            ? adminIamContext.isPrincipalAdmin
              ? 'Principal Admin IAM'
              : 'Verified Admin IAM'
            : 'Demo Admin'
        }
        navItems={visibleNavItems}
        homePath={ADMIN_ROUTES.DASHBOARD}
        userDisplayName={
          adminIamAccount?.full_name || adminIamContext.tierLabel || 'Admin'
        }
        userEmail={
          adminIamAccount?.admin_email ?? authUser?.email ?? 'admin@spotza.pilot'
        }
        webOnly={true}
        onOpenRoleSwitcher={() => setIsRoleModalOpen(true)}
        onSignOut={handleSignOut}
      >
        <Outlet />
      </DashboardSidebarShell>

      <RoleSwitcherModal
        isOpen={isRoleModalOpen}
        onClose={() => setIsRoleModalOpen(false)}
      />
    </>
  );
}
