import {
  Activity,
  BarChart3,
  Bell,
  Bookmark,
  Briefcase,
  Building2,
  CalendarCheck2,
  CarFront,
  Compass,
  Grid3x3,
  HardDrive,
  HelpCircle,
  Home,
  KeyRound,
  LayoutDashboard,
  MapPin,
  MessageSquareWarning,
  Network,
  Plug,
  PlusCircle,
  Search,
  Settings,
  ShieldAlert,
  Sliders,
  Tag,
  User,
  Users,
  Wallet,
  type LucideIcon,
} from 'lucide-react';
import type { AdminPermission } from './permissions';
import {
  ADMIN_ROUTES,
  BUSINESS_ROUTES,
  DRIVER_ROUTES,
  OWNER_ROUTES,
} from './routes';

export interface RoleNavItem {
  id: string;
  label: string;
  shortLabel?: string;
  path: string;
  icon: LucideIcon;
  section?: 'primary' | 'operations' | 'account' | 'system';
  requiredPermission?: AdminPermission;
}

/**
 * 1. Driver Navigation Items (8 required entries)
 */
export const DRIVER_NAV_ITEMS: readonly RoleNavItem[] = [
  {
    id: 'driver-home',
    label: 'Home / Discover Parking',
    shortLabel: 'Discover',
    path: DRIVER_ROUTES.HOME,
    icon: Compass,
    section: 'primary',
  },
  {
    id: 'driver-search',
    label: 'Search Facilities',
    shortLabel: 'Search',
    path: DRIVER_ROUTES.SEARCH,
    icon: Search,
    section: 'primary',
  },
  {
    id: 'driver-bookings',
    label: 'My Bookings',
    shortLabel: 'Bookings',
    path: DRIVER_ROUTES.BOOKINGS,
    icon: CalendarCheck2,
    section: 'primary',
  },
  {
    id: 'driver-saved',
    label: 'Saved Locations',
    shortLabel: 'Saved',
    path: DRIVER_ROUTES.SAVED,
    icon: Bookmark,
    section: 'primary',
  },
  {
    id: 'driver-vehicles',
    label: 'Vehicles',
    shortLabel: 'Vehicles',
    path: DRIVER_ROUTES.VEHICLES,
    icon: CarFront,
    section: 'account',
  },
  {
    id: 'driver-profile',
    label: 'Profile',
    shortLabel: 'Profile',
    path: DRIVER_ROUTES.PROFILE,
    icon: User,
    section: 'account',
  },
  {
    id: 'driver-notifications',
    label: 'Notifications',
    shortLabel: 'Alerts',
    path: DRIVER_ROUTES.NOTIFICATIONS,
    icon: Bell,
    section: 'account',
  },
  {
    id: 'driver-help',
    label: 'Help & Support',
    shortLabel: 'Help',
    path: DRIVER_ROUTES.HELP,
    icon: HelpCircle,
    section: 'account',
  },
] as const;

/**
 * 2. Individual Owner Navigation Items (8 required entries)
 */
export const OWNER_NAV_ITEMS: readonly RoleNavItem[] = [
  {
    id: 'owner-overview',
    label: 'Overview',
    shortLabel: 'Overview',
    path: OWNER_ROUTES.DASHBOARD,
    icon: Home,
    section: 'primary',
  },
  {
    id: 'owner-facilities',
    label: 'My Facilities',
    shortLabel: 'Facilities',
    path: OWNER_ROUTES.FACILITIES,
    icon: MapPin,
    section: 'primary',
  },
  {
    id: 'owner-add-facility',
    label: 'Add New Facility',
    shortLabel: 'Add Spot',
    path: OWNER_ROUTES.ADD_FACILITY,
    icon: PlusCircle,
    section: 'primary',
  },
  {
    id: 'owner-bookings',
    label: 'Bookings',
    shortLabel: 'Bookings',
    path: OWNER_ROUTES.BOOKINGS,
    icon: CalendarCheck2,
    section: 'operations',
  },
  {
    id: 'owner-pricing',
    label: 'Pricing & Availability',
    shortLabel: 'Pricing',
    path: OWNER_ROUTES.PRICING,
    icon: Tag,
    section: 'operations',
  },
  {
    id: 'owner-earnings',
    label: 'Earnings & Settlements',
    shortLabel: 'Earnings',
    path: OWNER_ROUTES.EARNINGS,
    icon: Wallet,
    section: 'operations',
  },
  {
    id: 'owner-complaints',
    label: 'Complaints',
    shortLabel: 'Complaints',
    path: OWNER_ROUTES.COMPLAINTS,
    icon: MessageSquareWarning,
    section: 'account',
  },
  {
    id: 'owner-profile',
    label: 'Profile & Settings',
    shortLabel: 'Settings',
    path: OWNER_ROUTES.PROFILE,
    icon: Settings,
    section: 'account',
  },
] as const;

/**
 * 3. Operator / Business Partner Navigation Items (12 required entries)
 * Resolves paths dynamically against `/partner` or `/business` alias namespace.
 */
export function getOperatorNavItems(isBusinessAlias: boolean): readonly RoleNavItem[] {
  return [
    {
      id: 'operator-overview',
      label: 'Overview',
      shortLabel: 'Overview',
      path: isBusinessAlias
        ? BUSINESS_ROUTES.ALIAS_DASHBOARD
        : BUSINESS_ROUTES.DASHBOARD,
      icon: LayoutDashboard,
      section: 'primary',
    },
    {
      id: 'operator-facilities',
      label: 'Facility Management',
      shortLabel: 'Facilities',
      path: isBusinessAlias
        ? BUSINESS_ROUTES.ALIAS_FACILITIES
        : BUSINESS_ROUTES.FACILITIES,
      icon: Building2,
      section: 'primary',
    },
    {
      id: 'operator-add-facility',
      label: 'Add New Facility',
      shortLabel: 'Add',
      path: isBusinessAlias
        ? BUSINESS_ROUTES.ALIAS_ADD_FACILITY
        : BUSINESS_ROUTES.ADD_FACILITY,
      icon: PlusCircle,
      section: 'primary',
    },
    {
      id: 'operator-multi-facility',
      label: 'Multiple Facility Management',
      shortLabel: 'Portfolio',
      path: isBusinessAlias
        ? BUSINESS_ROUTES.ALIAS_MULTI_FACILITY
        : BUSINESS_ROUTES.MULTI_FACILITY,
      icon: Network,
      section: 'operations',
    },
    {
      id: 'operator-staff',
      label: 'Staff Management',
      shortLabel: 'Staff',
      path: isBusinessAlias ? BUSINESS_ROUTES.ALIAS_STAFF : BUSINESS_ROUTES.STAFF,
      icon: Users,
      section: 'operations',
    },
    {
      id: 'operator-bookings',
      label: 'Bookings',
      shortLabel: 'Bookings',
      path: isBusinessAlias
        ? BUSINESS_ROUTES.ALIAS_BOOKINGS
        : BUSINESS_ROUTES.BOOKINGS,
      icon: CalendarCheck2,
      section: 'operations',
    },
    {
      id: 'operator-pricing',
      label: 'Pricing & Availability',
      shortLabel: 'Pricing',
      path: isBusinessAlias
        ? BUSINESS_ROUTES.ALIAS_PRICING
        : BUSINESS_ROUTES.PRICING,
      icon: Tag,
      section: 'operations',
    },
    {
      id: 'operator-earnings',
      label: 'Earnings & Settlements',
      shortLabel: 'Earnings',
      path: isBusinessAlias
        ? BUSINESS_ROUTES.ALIAS_EARNINGS
        : BUSINESS_ROUTES.EARNINGS,
      icon: Wallet,
      section: 'operations',
    },
    {
      id: 'operator-sism-bay-generator',
      label: 'SISM Bay Generator',
      shortLabel: 'Bay Plan',
      path: isBusinessAlias
        ? BUSINESS_ROUTES.ALIAS_SISM_BAY_GENERATOR
        : BUSINESS_ROUTES.SISM_BAY_GENERATOR,
      icon: Grid3x3,
      section: 'operations',
    },
    {
      id: 'operator-complaints',
      label: 'Complaints & Disputes',
      shortLabel: 'Disputes',
      path: isBusinessAlias
        ? BUSINESS_ROUTES.ALIAS_COMPLAINTS
        : BUSINESS_ROUTES.COMPLAINTS,
      icon: MessageSquareWarning,
      section: 'account',
    },
    {
      id: 'operator-integrations',
      label: 'Integrations',
      shortLabel: 'Integrations',
      path: isBusinessAlias
        ? BUSINESS_ROUTES.ALIAS_INTEGRATIONS
        : BUSINESS_ROUTES.INTEGRATIONS,
      icon: Plug,
      section: 'account',
    },
    {
      id: 'operator-settings',
      label: 'Settings',
      shortLabel: 'Settings',
      path: isBusinessAlias
        ? BUSINESS_ROUTES.ALIAS_PROFILE
        : BUSINESS_ROUTES.PROFILE,
      icon: Settings,
      section: 'account',
    },
  ];
}

/**
 * 4. Admin Command Centre Navigation Items (14 required entries, Web-only, Permission-controlled)
 */
export const ADMIN_NAV_ITEMS: readonly RoleNavItem[] = [
  {
    id: 'admin-overview',
    label: 'Overview',
    path: ADMIN_ROUTES.DASHBOARD,
    icon: LayoutDashboard,
    section: 'primary',
    requiredPermission: 'admin.overview.view',
  },
  {
    id: 'admin-users',
    label: 'User Management',
    path: ADMIN_ROUTES.USERS,
    icon: Users,
    section: 'primary',
    requiredPermission: 'admin.users.manage',
  },
  {
    id: 'admin-facilities',
    label: 'Facility Management',
    path: ADMIN_ROUTES.FACILITIES,
    icon: Building2,
    section: 'primary',
    requiredPermission: 'admin.facilities.manage',
  },
  {
    id: 'admin-bookings',
    label: 'Booking Management',
    path: ADMIN_ROUTES.BOOKINGS,
    icon: CalendarCheck2,
    section: 'operations',
    requiredPermission: 'admin.bookings.manage',
  },
  {
    id: 'admin-business-models',
    label: 'Business Models',
    path: ADMIN_ROUTES.BUSINESS_MODELS,
    icon: Briefcase,
    section: 'operations',
    requiredPermission: 'admin.business_models.manage',
  },
  {
    id: 'admin-earnings',
    label: 'Earnings & Settlements',
    path: ADMIN_ROUTES.EARNINGS,
    icon: Wallet,
    section: 'operations',
    requiredPermission: 'admin.earnings.manage',
  },
  {
    id: 'admin-claims',
    label: 'Vehicle Protection & Claims',
    path: ADMIN_ROUTES.CLAIMS,
    icon: ShieldAlert,
    section: 'operations',
    requiredPermission: 'admin.claims.manage',
  },
  {
    id: 'admin-features',
    label: 'Feature Catalogue',
    path: ADMIN_ROUTES.FEATURES,
    icon: Sliders,
    section: 'operations',
    requiredPermission: 'admin.features.manage',
  },
  {
    id: 'admin-connect',
    label: 'SPOTZA Connect',
    path: ADMIN_ROUTES.CONNECT,
    icon: Plug,
    section: 'operations',
    requiredPermission: 'admin.connect.manage',
  },
  {
    id: 'admin-analytics',
    label: 'Analytics & Reports',
    path: ADMIN_ROUTES.ANALYTICS,
    icon: BarChart3,
    section: 'operations',
    requiredPermission: 'admin.analytics.view',
  },
  {
    id: 'admin-complaints',
    label: 'Complaints & Support',
    path: ADMIN_ROUTES.COMPLAINTS,
    icon: MessageSquareWarning,
    section: 'operations',
    requiredPermission: 'admin.complaints.manage',
  },
  {
    id: 'admin-iam',
    label: 'Admin Identity & Access Management',
    path: ADMIN_ROUTES.IAM,
    icon: KeyRound,
    section: 'system',
    requiredPermission: 'admin.iam.manage',
  },
  {
    id: 'admin-monitoring',
    label: 'System Monitoring',
    path: ADMIN_ROUTES.MONITORING,
    icon: Activity,
    section: 'system',
    requiredPermission: 'admin.monitoring.view',
  },
  {
    id: 'admin-storage',
    label: 'Storage Management',
    path: ADMIN_ROUTES.STORAGE,
    icon: HardDrive,
    section: 'system',
    requiredPermission: 'admin.storage.manage',
  },
] as const;
