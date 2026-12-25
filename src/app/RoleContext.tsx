import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import type { UserRole } from '@/src/types/account';

export type SpotzaUserRole = UserRole;

const SESSION_INITIALIZED_KEY = 'spotza_role_session_initialized';
const SESSION_ACTIVE_ROLE_KEY = 'spotza_active_role';

function readSessionInitialized(): boolean {
  try {
    return window.sessionStorage.getItem(SESSION_INITIALIZED_KEY) === 'true';
  } catch {
    return false;
  }
}

function readStoredRole(): SpotzaUserRole {
  try {
    const raw = window.sessionStorage.getItem(SESSION_ACTIVE_ROLE_KEY);
    if (
      raw === 'individual-owner' ||
      raw === 'business-partner' ||
      raw === 'admin'
    ) {
      return raw;
    }
    return 'driver';
  } catch {
    return 'driver';
  }
}

interface RoleContextValue {
  activeRole: SpotzaUserRole;
  hasSelectedInitialRole: boolean;
  selectInitialRole: (role: SpotzaUserRole) => void;
  switchRole: (role: SpotzaUserRole) => void;
  resetRoleSessionForFreshLaunch: () => void;
}

const RoleContext = createContext<RoleContextValue | null>(null);

export function RoleProvider({ children }: { children: ReactNode }) {
  const [hasSelectedInitialRole, setHasSelectedInitialRole] = useState<boolean>(
    () => readSessionInitialized()
  );
  const [activeRole, setActiveRole] = useState<SpotzaUserRole>(() =>
    readStoredRole()
  );

  const persistRole = useCallback((role: SpotzaUserRole) => {
    setActiveRole(role);
    setHasSelectedInitialRole(true);
    try {
      window.sessionStorage.setItem(SESSION_INITIALIZED_KEY, 'true');
      window.sessionStorage.setItem(SESSION_ACTIVE_ROLE_KEY, role);
    } catch {
      /* Ignore storage restrictions in private modes */
    }
  }, []);

  const selectInitialRole = useCallback(
    (role: SpotzaUserRole) => {
      persistRole(role);
    },
    [persistRole]
  );

  const switchRole = useCallback(
    (role: SpotzaUserRole) => {
      persistRole(role);
    },
    [persistRole]
  );

  const resetRoleSessionForFreshLaunch = useCallback(() => {
    setHasSelectedInitialRole(false);
    try {
      window.sessionStorage.removeItem(SESSION_INITIALIZED_KEY);
    } catch {
      /* Ignore storage errors */
    }
  }, []);

  const value = useMemo<RoleContextValue>(
    () => ({
      activeRole,
      hasSelectedInitialRole,
      selectInitialRole,
      switchRole,
      resetRoleSessionForFreshLaunch,
    }),
    [
      activeRole,
      hasSelectedInitialRole,
      resetRoleSessionForFreshLaunch,
      selectInitialRole,
      switchRole,
    ]
  );

  return <RoleContext.Provider value={value}>{children}</RoleContext.Provider>;
}

export function useRole(): RoleContextValue {
  const ctx = useContext(RoleContext);
  if (!ctx) {
    throw new Error('useRole must be used within a RoleProvider');
  }
  return ctx;
}
