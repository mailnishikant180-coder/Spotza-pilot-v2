import type {
  AccountSessionState,
  AuthEntryStatus,
  CustomerProfile,
  UserAccount,
  UserRole,
} from './account';

export type { AuthEntryStatus };

/**
 * Placeholder authentication state & service interface prepared for Structure 07 integration.
 * No real tokens, passwords, OTP verification, or persistent browser credentials are stored here.
 */
export interface PlaceholderCustomerSession {
  account: UserAccount;
  customerProfile: CustomerProfile;
  sessionState: AccountSessionState;
}

export interface Structure07AuthService {
  getCurrentUser: () => UserAccount | null;
  checkAuthenticationState: () => AuthEntryStatus;
  restoreSession: () => Promise<AccountSessionState>;
  signOut: () => void;
  getEnabledUserRoles: () => readonly UserRole[];
  switchActiveRole: (role: UserRole) => boolean;
}
