import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type { User } from '@supabase/supabase-js';
import {
  DEFAULT_MAP_PROVIDER_SETTING,
  assignUserRole,
  getAllFeatureFlags,
  getBusinessProfilesByOwner,
  getMyAdminIamContext,
  getProfileByUserId,
  getPublicMapProviderSetting,
  getRolesByUserId,
  restoreSupabaseAuthSession,
  signOutSupabaseAuth,
  subscribeToSupabaseAuthChanges,
  submitRoleApprovalRequest,
  updateProfileByUserId,
  upsertOwnProfile,
  validateSupabaseConfig,
  type AdminMapProviderSetting,
  type ServiceResult,
} from '@/src/services';
import {
  resolveVerifiedAdminAccessContext,
  type AdminPermissionAssignment,
  type VerifiedAdminAccessContext,
  type VerifiedAdminAccountSummary,
} from '@/src/constants/permissions';
import {
  DEMO_PRIMARY_ACCOUNT_ID,
  PLACEHOLDER_BUSINESS_PROFILE,
  PLACEHOLDER_CUSTOMER_PROFILE,
  PLACEHOLDER_OWNER_PROFILE,
  PLACEHOLDER_USER_ACCOUNT,
  PlaceholderAuthService,
} from '@/src/services/authService';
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
import type {
  BusinessProfileRow,
  DbUserRole,
  FeatureFlagRow,
  ProfileRow,
  UserRoleRow,
} from '@/src/types/database';

const PREVIEW_AUTH_STATUS_KEY = 'spotza_preview_auth_status';

export function mapDbRoleToUiRole(role: DbUserRole): UserRole {
  switch (role) {
    case 'individual_owner':
      return 'individual-owner';
    case 'business_partner':
      return 'business-partner';
    case 'admin':
      return 'admin';
    default:
      return 'driver';
  }
}

export function mapUiRoleToDbRole(role: UserRole): DbUserRole {
  switch (role) {
    case 'individual-owner':
      return 'individual_owner';
    case 'business-partner':
      return 'business_partner';
    case 'admin':
      return 'admin';
    default:
      return 'driver';
  }
}

function readSessionPreviewAuthStatus(): AuthEntryStatus {
  try {
    const raw = window.sessionStorage.getItem(PREVIEW_AUTH_STATUS_KEY);
    if (
      raw === 'logged-out' ||
      raw === 'expired' ||
      raw === 'new-customer' ||
      raw === 'authenticated'
    ) {
      return raw;
    }
    return 'authenticated';
  } catch {
    return 'authenticated';
  }
}

export interface AuthContextValue {
  authStatus: AuthEntryStatus;
  isAuthenticated: boolean;
  isAuthLoading: boolean;
  isLiveBackend: boolean;
  isDemoMode: boolean;
  isPasswordRecoveryMode: boolean;
  authUser: User | null;
  liveProfile: ProfileRow | null;
  featureFlags: readonly FeatureFlagRow[];
  mapProviderSetting: AdminMapProviderSetting;
  account: UserAccount | null;
  customerProfile: CustomerProfile | null;
  ownerProfile: OwnerProfile | null;
  businessProfile: BusinessProfile | null;
  enabledRoles: readonly UserRole[];
  pendingRoleRequests: readonly UserRole[];
  isInternalAdmin: boolean;
  adminIamAccount: VerifiedAdminAccountSummary | null;
  adminPermissionAssignments: readonly AdminPermissionAssignment[];
  adminAccessBlockedReason: string | null;
  adminIamContext: VerifiedAdminAccessContext;
  sessionState: AccountSessionState;
  authService: Structure07AuthService;
  refreshAccountData: () => Promise<void>;
  updateFullName: (fullName: string) => Promise<ServiceResult<ProfileRow>>;
  enableAccountRole: (
    role: 'individual-owner' | 'business-partner'
  ) => Promise<ServiceResult<UserRoleRow>>;
  signOut: () => Promise<void>;
  clearPasswordRecoveryMode: () => void;
  restoreSessionPreview: () => void;
  signOutPreview: () => void;
  setAuthEntryPreviewStatus: (status: AuthEntryStatus) => void;
  requestRoleActivation: (role: UserRole) => void;
  toggleRoleEnabledPreview: (role: UserRole, enabled: boolean) => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const backendConfig = validateSupabaseConfig();
  const isLiveBackend = backendConfig.isConfigured;
  const isDemoMode = backendConfig.isDemoMode;

  const [authStatus, setAuthStatus] = useState<AuthEntryStatus>(() =>
    isLiveBackend
      ? 'checking'
      : isDemoMode
        ? readSessionPreviewAuthStatus()
        : 'logged-out'
  );
  const [authUser, setAuthUser] = useState<User | null>(null);
  const [liveProfile, setLiveProfile] = useState<ProfileRow | null>(null);
  const [liveBusinessProfiles, setLiveBusinessProfiles] = useState<
    readonly BusinessProfileRow[]
  >([]);
  const [featureFlags, setFeatureFlags] = useState<readonly FeatureFlagRow[]>(
    []
  );
  const [mapProviderSetting, setMapProviderSetting] =
    useState<AdminMapProviderSetting>(DEFAULT_MAP_PROVIDER_SETTING);
  const [isPasswordRecoveryMode, setIsPasswordRecoveryMode] = useState(false);

  const [enabledRoles, setEnabledRoles] = useState<UserRole[]>(() =>
    isLiveBackend
      ? ['driver']
      : ['driver', 'individual-owner', 'business-partner']
  );
  const [pendingRoleRequests, setPendingRoleRequests] = useState<UserRole[]>(
    []
  );
  const [adminIamAccount, setAdminIamAccount] =
    useState<VerifiedAdminAccountSummary | null>(null);
  const [adminPermissionAssignments, setAdminPermissionAssignments] = useState<
    readonly AdminPermissionAssignment[]
  >([]);
  const [adminAccessBlockedReason, setAdminAccessBlockedReason] = useState<
    string | null
  >(null);
  const [isInternalAdmin, setIsInternalAdmin] = useState(false);

  const loadLiveAccountContext = useCallback(async (user: User) => {
    const [profileRes, rolesRes, businessRes, flagsRes, mapSettingRes, iamRes] =
      await Promise.all([
        getProfileByUserId(user.id),
        getRolesByUserId(user.id),
        getBusinessProfilesByOwner(user.id),
        getAllFeatureFlags(),
        getPublicMapProviderSetting(),
        getMyAdminIamContext(),
      ]);

    const dbRoles = rolesRes.ok
      ? rolesRes.data.map((row) => mapDbRoleToUiRole(row.role))
      : [];
    const hasInternalMarker =
      user.app_metadata?.spotza_identity_type === 'internal_admin' ||
      (iamRes.ok && iamRes.data.is_internal_admin) ||
      dbRoles.includes('admin');

    let resolvedProfile = profileRes.ok ? profileRes.data : null;
    if (profileRes.ok && !resolvedProfile && !hasInternalMarker) {
      const metadataName =
        typeof user.user_metadata?.full_name === 'string'
          ? user.user_metadata.full_name
          : '';
      const upsertRes = await upsertOwnProfile({
        id: user.id,
        full_name: metadataName,
        email: user.email ?? null,
        phone: user.phone ?? null,
        account_status:
          user.email_confirmed_at || user.phone_confirmed_at
            ? 'active'
            : 'pending_verification',
      });
      if (upsertRes.ok) {
        resolvedProfile = upsertRes.data;
      }
    }

    let resolvedRoles: UserRole[] = [];
    if (hasInternalMarker) {
      setIsInternalAdmin(true);
      const hasExternalConflict = dbRoles.some((r) => r !== 'admin');
      if (hasExternalConflict) {
        setAdminIamAccount(null);
        setAdminPermissionAssignments([]);
        setAdminAccessBlockedReason('IDENTITY_BOUNDARY_CONFLICT');
        resolvedRoles = [];
      } else if (iamRes.ok && iamRes.data.is_active && iamRes.data.account) {
        setAdminIamAccount(iamRes.data.account);
        setAdminPermissionAssignments(iamRes.data.assignments);
        setAdminAccessBlockedReason(null);
        resolvedRoles = ['admin'];
      } else {
        setAdminIamAccount(iamRes.ok ? iamRes.data.account : null);
        setAdminPermissionAssignments([]);
        setAdminAccessBlockedReason(
          iamRes.ok
            ? iamRes.data.blocked_reason ?? 'ADMIN_VERIFICATION_REQUIRED'
            : 'ADMIN_VERIFICATION_FAILED'
        );
        resolvedRoles = [];
      }
    } else {
      setIsInternalAdmin(false);
      setAdminIamAccount(null);
      setAdminPermissionAssignments([]);
      setAdminAccessBlockedReason(null);

      if (dbRoles.length > 0) {
        resolvedRoles = dbRoles;
      } else {
        const baselineRes = await assignUserRole({
          user_id: user.id,
          role: 'driver',
        });
        resolvedRoles = baselineRes.ok ? ['driver'] : ['driver'];
      }

      if (!resolvedRoles.includes('driver')) {
        resolvedRoles = ['driver', ...resolvedRoles];
      }
    }

    if (
      resolvedProfile &&
      (resolvedProfile.account_status === 'suspended' ||
        resolvedProfile.account_status === 'deactivated')
    ) {
      setLiveProfile(resolvedProfile);
      setEnabledRoles([]);
      setAdminIamAccount(null);
      setAdminPermissionAssignments([]);
      setAdminAccessBlockedReason('ACCOUNT_SUSPENDED');
      setAuthStatus('logged-out');
      await signOutSupabaseAuth();
      return;
    }

    setLiveProfile(resolvedProfile);
    setEnabledRoles(resolvedRoles);
    setLiveBusinessProfiles(hasInternalMarker ? [] : businessRes.ok ? businessRes.data : []);
    if (flagsRes.ok) {
      setFeatureFlags(flagsRes.data);
    }
    if (mapSettingRes.ok) {
      setMapProviderSetting(mapSettingRes.data);
    }
  }, []);

  const refreshAccountData = useCallback(async () => {
    if (!isLiveBackend) return;

    const [flagsRes, mapSettingRes] = await Promise.all([
      getAllFeatureFlags(),
      getPublicMapProviderSetting(),
    ]);
    if (flagsRes.ok) {
      setFeatureFlags(flagsRes.data);
    }
    if (mapSettingRes.ok) {
      setMapProviderSetting(mapSettingRes.data);
    }

    if (authUser) {
      await loadLiveAccountContext(authUser);
    }
  }, [authUser, isLiveBackend, loadLiveAccountContext]);

  useEffect(() => {
    if (!isLiveBackend) return;

    let mounted = true;

    const bootstrapSession = async () => {
      try {
        const result = await restoreSupabaseAuthSession();
        if (!mounted) return;

        if (!result.ok) {
          setAuthUser(null);
          setLiveProfile(null);
          setEnabledRoles(['driver']);
          setAuthStatus('logged-out');
          return;
        }

        if (result.data.isExpired) {
          setAuthUser(null);
          setLiveProfile(null);
          setEnabledRoles(['driver']);
          setAuthStatus('expired');
          return;
        }

        if (result.data.user && result.data.session) {
          setAuthUser(result.data.user);
          setAuthStatus('authenticated');
          await loadLiveAccountContext(result.data.user);
        } else {
          setAuthUser(null);
          setLiveProfile(null);
          setEnabledRoles(['driver']);
          setAuthStatus('logged-out');
          const [flagsRes, mapSettingRes] = await Promise.all([
            getAllFeatureFlags(),
            getPublicMapProviderSetting(),
          ]);
          if (mounted && flagsRes.ok) {
            setFeatureFlags(flagsRes.data);
          }
          if (mounted && mapSettingRes.ok) {
            setMapProviderSetting(mapSettingRes.data);
          }
        }
      } catch {
        if (!mounted) return;
        setAuthUser(null);
        setLiveProfile(null);
        setLiveBusinessProfiles([]);
        setEnabledRoles(['driver']);
        setAuthStatus('logged-out');
      }
    };

    void bootstrapSession();

    const unsubscribe = subscribeToSupabaseAuthChanges((event, session) => {
      if (!mounted) return;

      if (event === 'PASSWORD_RECOVERY') {
        setIsPasswordRecoveryMode(true);
      }

      if (event === 'SIGNED_OUT' || !session?.user) {
        setAuthUser(null);
        setLiveProfile(null);
        setLiveBusinessProfiles([]);
        setIsInternalAdmin(false);
        setAdminIamAccount(null);
        setAdminPermissionAssignments([]);
        setAdminAccessBlockedReason(null);
        setEnabledRoles(['driver']);
        setAuthStatus('logged-out');
        return;
      }

      setAuthUser(session.user);
      setAuthStatus('authenticated');
      void loadLiveAccountContext(session.user).catch(() => {
        if (!mounted) return;
        setEnabledRoles([]);
      });
    });

    return () => {
      mounted = false;
      unsubscribe?.();
    };
  }, [isLiveBackend, loadLiveAccountContext]);

  const persistPreviewStatus = useCallback((status: AuthEntryStatus) => {
    setAuthStatus(status);
    try {
      window.sessionStorage.setItem(PREVIEW_AUTH_STATUS_KEY, status);
    } catch {
      /* Ignore storage restrictions */
    }
  }, []);

  const restoreSessionPreview = useCallback(() => {
    if (isLiveBackend) return;
    persistPreviewStatus('authenticated');
  }, [isLiveBackend, persistPreviewStatus]);

  const signOutPreview = useCallback(() => {
    if (isLiveBackend) {
      void signOutSupabaseAuth();
      setAuthUser(null);
      setLiveProfile(null);
      setIsInternalAdmin(false);
      setAdminIamAccount(null);
      setAdminPermissionAssignments([]);
      setAdminAccessBlockedReason(null);
      setAuthStatus('logged-out');
      return;
    }
    persistPreviewStatus('logged-out');
  }, [isLiveBackend, persistPreviewStatus]);

  const signOut = useCallback(async () => {
    if (isLiveBackend) {
      await signOutSupabaseAuth();
      setAuthUser(null);
      setLiveProfile(null);
      setLiveBusinessProfiles([]);
      setIsInternalAdmin(false);
      setAdminIamAccount(null);
      setAdminPermissionAssignments([]);
      setAdminAccessBlockedReason(null);
      setEnabledRoles(['driver']);
      setIsPasswordRecoveryMode(false);
      setAuthStatus('logged-out');
      return;
    }
    persistPreviewStatus('logged-out');
  }, [isLiveBackend, persistPreviewStatus]);

  const setAuthEntryPreviewStatus = useCallback(
    (status: AuthEntryStatus) => {
      if (isLiveBackend) return;
      persistPreviewStatus(status);
    },
    [isLiveBackend, persistPreviewStatus]
  );

  const requestRoleActivation = useCallback((role: UserRole) => {
    if (role === 'admin') return;
    setPendingRoleRequests((prev) =>
      prev.includes(role) ? prev : [...prev, role]
    );
  }, []);

  const toggleRoleEnabledPreview = useCallback(
    (role: UserRole, enabled: boolean) => {
      if (isLiveBackend || role === 'admin') return;
      setEnabledRoles((prev) => {
        if (enabled) {
          return prev.includes(role) ? prev : [...prev, role];
        }
        if (role === 'driver') {
          return prev;
        }
        return prev.filter((item) => item !== role);
      });
      if (enabled) {
        setPendingRoleRequests((prev) => prev.filter((item) => item !== role));
      }
    },
    [isLiveBackend]
  );

  const enableAccountRole = useCallback(
    async (
      role: 'individual-owner' | 'business-partner'
    ): Promise<ServiceResult<UserRoleRow>> => {
      if (!isLiveBackend || !authUser) {
        return {
          ok: false,
          source: 'unconfigured',
          error: {
            code: 'BACKEND_NOT_CONFIGURED',
            message:
              'Supabase Auth session is required to persist role activation.',
          },
        };
      }

      if (isInternalAdmin) {
        return {
          ok: false,
          source: 'supabase',
          error: {
            code: 'PERMISSION_DENIED',
            message:
              'Internal Admin identities cannot enable external Driver, Owner, or Partner roles.',
          },
        };
      }

      const dbRole = mapUiRoleToDbRole(role) as Exclude<DbUserRole, 'admin'>;
      const res = await assignUserRole({
        user_id: authUser.id,
        role: dbRole,
      });

      if (
        !res.ok &&
        res.error.details === 'ROLE_APPROVAL_REQUIRED' &&
        (dbRole === 'individual_owner' || dbRole === 'business_partner')
      ) {
        const approvalRes = await submitRoleApprovalRequest({
          userId: authUser.id,
          requestedRole: dbRole,
        });
        return {
          ok: false,
          source: 'supabase',
          error: {
            code: approvalRes.ok ? 'PERMISSION_DENIED' : approvalRes.error.code,
            details: approvalRes.ok ? 'ROLE_APPROVAL_PENDING' : approvalRes.error.details,
            message: approvalRes.ok
              ? `Your request for ${role.replace('-', ' ')} access has been submitted for administrator approval.`
              : approvalRes.error.message,
          },
        };
      }

      if (res.ok) {
        await loadLiveAccountContext(authUser);
      }

      return res;
    },
    [authUser, isInternalAdmin, isLiveBackend, loadLiveAccountContext]
  );

  const updateFullName = useCallback(
    async (fullName: string): Promise<ServiceResult<ProfileRow>> => {
      const trimmed = fullName.trim();
      if (!isLiveBackend || !authUser) {
        return {
          ok: false,
          source: 'unconfigured',
          error: {
            code: 'BACKEND_NOT_CONFIGURED',
            message:
              'Supabase Auth session is required to update profile details.',
          },
        };
      }

      const res = await updateProfileByUserId(authUser.id, {
        full_name: trimmed,
      });

      if (res.ok) {
        setLiveProfile(res.data);
      }

      return res;
    },
    [authUser, isLiveBackend]
  );

  const clearPasswordRecoveryMode = useCallback(() => {
    setIsPasswordRecoveryMode(false);
  }, []);

  const isAuthenticated = authStatus === 'authenticated';
  const isAuthLoading = authStatus === 'checking';

  const account = useMemo<UserAccount | null>(() => {
    if (!isAuthenticated) return null;
    if (isDemoMode) return PLACEHOLDER_USER_ACCOUNT;
    if (!authUser) return null;

    const emailVerified = Boolean(authUser.email_confirmed_at);
    const phoneVerified = Boolean(authUser.phone_confirmed_at);

    return {
      accountId: authUser.id,
      emailPlaceholder: liveProfile?.email ?? authUser.email ?? 'Not provided',
      mobilePlaceholder: liveProfile?.phone ?? authUser.phone ?? 'Not provided',
      emailVerified,
      phoneVerified,
      accountStatusLabel: liveProfile?.account_status ?? 'pending_verification',
      isPlaceholderIdentity: false,
      createdAtPlaceholder: liveProfile?.created_at ?? authUser.created_at,
    };
  }, [authUser, isAuthenticated, isDemoMode, liveProfile]);

  const customerProfile = useMemo<CustomerProfile | null>(() => {
    if (!isAuthenticated) return null;
    if (isDemoMode) return PLACEHOLDER_CUSTOMER_PROFILE;
    if (!authUser) return null;

    const fallbackName =
      typeof authUser.user_metadata?.full_name === 'string' &&
      authUser.user_metadata.full_name.trim()
        ? authUser.user_metadata.full_name.trim()
        : authUser.email ?? authUser.phone ?? 'SPOTZA Member';

    return {
      accountId: authUser.id,
      fullName: liveProfile?.full_name?.trim() || fallbackName,
      preferredLanguage: 'English',
      cityLabel: 'Delhi NCR',
    };
  }, [authUser, isAuthenticated, isDemoMode, liveProfile]);

  const ownerProfile = useMemo<OwnerProfile | null>(() => {
    if (!isAuthenticated) return null;
    if (isDemoMode) return PLACEHOLDER_OWNER_PROFILE;
    if (!authUser) return null;

    return {
      ownerProfileId: authUser.id,
      accountId: authUser.id,
      displayLabel: customerProfile?.fullName ?? 'Individual Owner',
      accountStatusPlaceholder:
        liveProfile?.account_status === 'active'
          ? 'Account Verified'
          : 'Pending Verification',
      defaultNeighborhood: 'Delhi NCR',
      payoutSchedulePlaceholder: 'Payout onboarding connects in Structure 10',
    };
  }, [authUser, customerProfile?.fullName, isAuthenticated, isDemoMode, liveProfile]);

  const businessProfile = useMemo<BusinessProfile | null>(() => {
    if (!isAuthenticated) return null;
    if (isDemoMode) return PLACEHOLDER_BUSINESS_PROFILE;
    if (!authUser) return null;

    const primaryBiz = liveBusinessProfiles[0];
    if (!primaryBiz) {
      return {
        businessProfileId: 'unregistered',
        accountId: authUser.id,
        businessName: 'No business profile registered yet',
        businessContactEmailPlaceholder: authUser.email ?? 'Not configured',
        businessContactPhonePlaceholder: authUser.phone ?? 'Not configured',
        businessAccountStatusPlaceholder: 'Not Registered',
        managementScope: 'Commercial Parking Operations',
        registrationPlaceholder: 'Create a business profile to manage properties',
      };
    }

    return {
      businessProfileId: primaryBiz.id,
      accountId: authUser.id,
      businessName: primaryBiz.business_name,
      businessContactEmailPlaceholder: primaryBiz.contact_email,
      businessContactPhonePlaceholder: primaryBiz.contact_phone,
      businessAccountStatusPlaceholder: primaryBiz.business_status,
      managementScope: primaryBiz.business_type,
      registrationPlaceholder: `Business ID: ${primaryBiz.id}`,
    };
  }, [authUser, isAuthenticated, isDemoMode, liveBusinessProfiles]);

  const sessionState = useMemo<AccountSessionState>(
    () => ({
      status: authStatus,
      accountId: isAuthenticated
        ? isDemoMode
          ? DEMO_PRIMARY_ACCOUNT_ID
          : authUser?.id ?? null
        : null,
      enabledRoles: isAuthenticated ? enabledRoles : [],
      pendingRoleRequests,
      activeRole: 'driver',
      isPlaceholderSession: isDemoMode,
    }),
    [
      authStatus,
      authUser?.id,
      enabledRoles,
      isAuthenticated,
      isDemoMode,
      pendingRoleRequests,
    ]
  );

  const adminIamContext = useMemo<VerifiedAdminAccessContext>(
    () =>
      resolveVerifiedAdminAccessContext({
        authUser,
        enabledRoles: isAuthenticated ? enabledRoles : [],
        adminAccount: adminIamAccount,
        assignments: adminPermissionAssignments,
        isLiveBackend,
        blockedReason: adminAccessBlockedReason,
      }),
    [
      adminAccessBlockedReason,
      adminIamAccount,
      adminPermissionAssignments,
      authUser,
      enabledRoles,
      isAuthenticated,
      isLiveBackend,
    ]
  );

  const authServiceRef = useRef<PlaceholderAuthService | null>(null);
  if (!authServiceRef.current) {
    authServiceRef.current = new PlaceholderAuthService(sessionState);
  } else {
    authServiceRef.current.syncState(sessionState);
  }

  const value = useMemo<AuthContextValue>(
    () => ({
      authStatus,
      isAuthenticated,
      isAuthLoading,
      isLiveBackend,
      isDemoMode,
      isPasswordRecoveryMode,
      authUser,
      liveProfile,
      featureFlags,
      mapProviderSetting,
      account,
      customerProfile,
      ownerProfile,
      businessProfile,
      enabledRoles: isAuthenticated ? enabledRoles : [],
      pendingRoleRequests,
      isInternalAdmin,
      adminIamAccount,
      adminPermissionAssignments,
      adminAccessBlockedReason,
      adminIamContext,
      sessionState,
      authService: authServiceRef.current!,
      refreshAccountData,
      updateFullName,
      enableAccountRole,
      signOut,
      clearPasswordRecoveryMode,
      restoreSessionPreview,
      signOutPreview,
      setAuthEntryPreviewStatus,
      requestRoleActivation,
      toggleRoleEnabledPreview,
    }),
    [
      account,
      adminAccessBlockedReason,
      adminIamAccount,
      adminIamContext,
      adminPermissionAssignments,
      authStatus,
      authUser,
      businessProfile,
      clearPasswordRecoveryMode,
      customerProfile,
      enableAccountRole,
      enabledRoles,
      featureFlags,
      isAuthLoading,
      isAuthenticated,
      isDemoMode,
      isInternalAdmin,
      isLiveBackend,
      isPasswordRecoveryMode,
      liveProfile,
      mapProviderSetting,
      ownerProfile,
      pendingRoleRequests,
      refreshAccountData,
      requestRoleActivation,
      restoreSessionPreview,
      sessionState,
      setAuthEntryPreviewStatus,
      signOut,
      signOutPreview,
      toggleRoleEnabledPreview,
      updateFullName,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return ctx;
}
