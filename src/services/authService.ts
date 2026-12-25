import type {
  AccountSessionState,
  AuthEntryStatus,
  BusinessProfile,
  CustomerProfile,
  OwnerProfile,
  UserAccount,
  UserRole,
} from '@/src/types/account';
import type { Structure07AuthService } from '@/src/types/auth';

/**
 * Structure 07 Authentication Integration Placeholder Service.
 * All operations run strictly in memory/session preview without real passwords,
 * OTP verification, or localStorage token storage.
 */
export const DEMO_PRIMARY_ACCOUNT_ID = 'acct_spotza_demo_01';

export const PLACEHOLDER_USER_ACCOUNT: UserAccount = {
  accountId: DEMO_PRIMARY_ACCOUNT_ID,
  emailPlaceholder: 'alex.mercer@spotza.example',
  mobilePlaceholder: '+1 (555) 010-4820',
  isPlaceholderIdentity: true,
  createdAtPlaceholder: 'Preview Account · Structure 04',
};

export const PLACEHOLDER_CUSTOMER_PROFILE: CustomerProfile = {
  accountId: DEMO_PRIMARY_ACCOUNT_ID,
  fullName: 'Alex Mercer (Demo)',
  preferredLanguage: 'English',
  cityLabel: 'Midtown Core',
};

export const PLACEHOLDER_OWNER_PROFILE: OwnerProfile = {
  ownerProfileId: 'own_prof_spotza_01',
  accountId: DEMO_PRIMARY_ACCOUNT_ID,
  displayLabel: 'Alex M. · Residential & Private Bay Host',
  accountStatusPlaceholder: 'Pending Verification (Structure 07)',
  defaultNeighborhood: 'Oakridge Residential',
  payoutSchedulePlaceholder: 'Payout account setup deferred to Structure 06/07',
};

export const PLACEHOLDER_BUSINESS_PROFILE: BusinessProfile = {
  businessProfileId: 'biz_prof_spotza_01',
  accountId: DEMO_PRIMARY_ACCOUNT_ID,
  businessName: 'Mercer Urban Mobility Properties (Demo)',
  businessContactEmailPlaceholder: 'ops@mercer-mobility.example',
  businessContactPhonePlaceholder: '+1 (555) 019-8840',
  businessAccountStatusPlaceholder: 'Pending Business Verification (Structure 07)',
  managementScope: 'Multi-level Garages & Fleet Parking Hubs',
  registrationPlaceholder: 'Business ID verification deferred to Structure 07',
};

export class PlaceholderAuthService implements Structure07AuthService {
  private state: AccountSessionState;

  constructor(initialState: AccountSessionState) {
    this.state = initialState;
  }

  public syncState(next: AccountSessionState) {
    this.state = next;
  }

  public getCurrentUser(): UserAccount | null {
    return this.state.status === 'authenticated'
      ? PLACEHOLDER_USER_ACCOUNT
      : null;
  }

  public checkAuthenticationState(): AuthEntryStatus {
    return this.state.status;
  }

  public async restoreSession(): Promise<AccountSessionState> {
    return this.state;
  }

  public signOut(): void {
    this.state = {
      ...this.state,
      status: 'logged-out',
      accountId: null,
    };
  }

  public getEnabledUserRoles(): readonly UserRole[] {
    return this.state.enabledRoles;
  }

  public switchActiveRole(role: UserRole): boolean {
    if (
      this.state.status !== 'authenticated' ||
      !this.state.enabledRoles.includes(role)
    ) {
      return false;
    }
    this.state = {
      ...this.state,
      activeRole: role,
    };
    return true;
  }
}
