/**
 * Logically separated domain interfaces prepared for Structure 06/07 backend & auth integration.
 * All ownership relationships use `accountId` rather than email or mobile numbers.
 */

export type UserRole =
  | 'driver'
  | 'individual-owner'
  | 'business-partner'
  | 'admin';

export type AuthEntryStatus =
  | 'checking'
  | 'authenticated'
  | 'logged-out'
  | 'expired'
  | 'new-customer';

/**
 * 1. Authentication identity (keyed by immutable `accountId`, never email/phone).
 */
export interface UserAccount {
  accountId: string;
  emailPlaceholder: string;
  mobilePlaceholder: string;
  emailVerified?: boolean;
  phoneVerified?: boolean;
  accountStatusLabel?: string;
  isPlaceholderIdentity: boolean;
  createdAtPlaceholder: string;
}

/**
 * 2. Customer profile (logically separate from auth credentials and business details).
 */
export interface CustomerProfile {
  accountId: string;
  fullName: string;
  preferredLanguage: string;
  cityLabel: string;
}

/**
 * 3. Role permissions & activation request state.
 */
export interface RolePermissionSet {
  accountId: string;
  enabledRoles: readonly UserRole[];
  pendingRoleRequests: readonly UserRole[];
}

export interface AccountSessionState {
  status: AuthEntryStatus;
  accountId: string | null;
  enabledRoles: readonly UserRole[];
  pendingRoleRequests: readonly UserRole[];
  activeRole: UserRole;
  isPlaceholderSession: boolean;
}

/**
 * 4. Individual Owner profile & owned parking listings.
 */
export interface OwnerProfile {
  ownerProfileId: string;
  accountId: string;
  displayLabel: string;
  accountStatusPlaceholder: string;
  defaultNeighborhood: string;
  payoutSchedulePlaceholder: string;
}

export interface OwnerParkingListing {
  id: string;
  ownerAccountId: string;
  title: string;
  area: string;
  address: string;
  hourlyRate: number;
  dailyCap: number;
  coverage: 'covered' | 'uncovered';
  listingStatusLabel: 'Demo Active' | 'Demo Paused';
  monthlyEstimate: number;
}

/**
 * 5. Business Partner profile & managed commercial properties.
 */
export interface BusinessProfile {
  businessProfileId: string;
  accountId: string;
  businessName: string;
  businessContactEmailPlaceholder: string;
  businessContactPhonePlaceholder: string;
  businessAccountStatusPlaceholder: string;
  managementScope: string;
  registrationPlaceholder: string;
}

export interface BusinessProperty {
  id: string;
  partnerAccountId: string;
  propertyName: string;
  district: string;
  totalBaysDemo: number;
  hourlyBaseRate: number;
  propertyStatusLabel: 'Demo Operational' | 'Demo Onboarding';
  monthlyRevenueEstimate: number;
}

/**
 * 6. Host-side demo booking records linked via `ownerAccountId` / `listingId`.
 */
export interface HostBookingRecord {
  id: string;
  accountId: string;
  roleScope: 'individual-owner' | 'business-partner';
  spaceName: string;
  dateLabel: string;
  timeRangeLabel: string;
  vehicleCategoryLabel: string;
  estimatedPayout: number;
  status: 'upcoming' | 'active' | 'completed';
  statusLabel: string;
}
