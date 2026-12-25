import { useState } from 'react';
import { ArrowLeft, ArrowLeftRight, LogOut } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '@/src/app/AuthContext';
import { useRole } from '@/src/app/RoleContext';
import { RoleSwitcherModal } from '@/src/app/RoleSwitcherModal';
import { Button, Container, Logo } from '@/src/components';
import { AccountManagementSection } from '@/src/components/account/AccountManagementSection';
import { AUTH_ROUTES } from '@/src/constants/routes';

export function AccountProfilePage() {
  const navigate = useNavigate();
  const { signOut } = useAuth();
  const { resetRoleSessionForFreshLaunch } = useRole();
  const [isRoleModalOpen, setIsRoleModalOpen] = useState(false);

  const handleSignOut = async () => {
    resetRoleSessionForFreshLaunch();
    await signOut();
    navigate(AUTH_ROUTES.SIGN_IN);
  };

  return (
    <div className="min-h-screen bg-[var(--spotza-warm-white)] py-8 text-[var(--spotza-text-primary)]">
      <Container maxWidth="lg" className="space-y-6">
        <header className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--spotza-border-subtle)] pb-4">
          <div className="flex items-center gap-3">
            <Logo size="sm" />
            <Button
              variant="ghost"
              size="sm"
              leftIcon={<ArrowLeft className="h-4 w-4" />}
              onClick={() => navigate(AUTH_ROUTES.ROLE_SELECTION)}
            >
              Role Selection
            </Button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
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
              variant="outline"
              size="sm"
              leftIcon={<LogOut className="h-4 w-4" />}
              onClick={() => void handleSignOut()}
            >
              Sign Out
            </Button>
          </div>
        </header>

        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-[var(--spotza-deep-forest)]">
            Account &amp; Profile Management
          </h1>
          <p className="mt-1 text-sm text-[var(--spotza-text-secondary)]">
            Shared profile, verification status, password management, and role
            permissions across Driver, Owner, and Business Partner workspaces.
          </p>
        </div>

        <AccountManagementSection />
      </Container>

      <RoleSwitcherModal
        isOpen={isRoleModalOpen}
        onClose={() => setIsRoleModalOpen(false)}
      />
    </div>
  );
}
