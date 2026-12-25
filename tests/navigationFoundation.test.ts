import { describe, expect, it } from 'bun:test';
import type { User } from '@supabase/supabase-js';
import {
  ADMIN_NAV_ITEMS,
  DRIVER_NAV_ITEMS,
  OWNER_NAV_ITEMS,
  getOperatorNavItems,
} from '../src/constants/navigation';
import {
  ADMIN_TIER_PERMISSIONS,
  ADMIN_TIER_RANK,
  hasAdminPermission,
  resolveAdminAccessContext,
  type AdminTier,
} from '../src/constants/permissions';
import {
  ADMIN_ROUTES,
  BUSINESS_ROUTES,
  DRIVER_ROUTES,
  OWNER_ROUTES,
} from '../src/constants/routes';

function makeMockSupabaseUser(overrides: {
  app_metadata?: Record<string, unknown>;
  user_metadata?: Record<string, unknown>;
}): User {
  return {
    id: 'user-test-id',
    aud: 'authenticated',
    role: 'authenticated',
    email: 'admin@spotza.in',
    app_metadata: overrides.app_metadata ?? {},
    user_metadata: overrides.user_metadata ?? {},
    created_at: '2026-12-01T00:00:00Z',
  } as User;
}

describe('SPOTZA Chunk 1: Role-Based Navigation & Admin Permission Foundation', () => {
  it('defines the 8 required Driver navigation entries under /driver', () => {
    expect(DRIVER_NAV_ITEMS.length).toBe(8);
    const labels = DRIVER_NAV_ITEMS.map((item) => item.label);
    expect(labels).toEqual([
      'Home / Discover Parking',
      'Search Facilities',
      'My Bookings',
      'Saved Locations',
      'Vehicles',
      'Profile',
      'Notifications',
      'Help & Support',
    ]);
    for (const item of DRIVER_NAV_ITEMS) {
      expect(item.path.startsWith(DRIVER_ROUTES.HOME)).toBe(true);
    }
  });

  it('defines the 8 required Individual Owner navigation entries under /owner', () => {
    expect(OWNER_NAV_ITEMS.length).toBe(8);
    const labels = OWNER_NAV_ITEMS.map((item) => item.label);
    expect(labels).toEqual([
      'Overview',
      'My Facilities',
      'Add New Facility',
      'Bookings',
      'Pricing & Availability',
      'Earnings & Settlements',
      'Complaints',
      'Profile & Settings',
    ]);
    for (const item of OWNER_NAV_ITEMS) {
      expect(item.path.startsWith(OWNER_ROUTES.DASHBOARD)).toBe(true);
    }
  });

  it('defines the 12 required Operator / Business Partner navigation entries for /partner and /business aliases', () => {
    const partnerItems = getOperatorNavItems(false);
    const businessItems = getOperatorNavItems(true);

    expect(partnerItems.length).toBe(12);
    expect(businessItems.length).toBe(12);

    const expectedLabels = [
      'Overview',
      'Facility Management',
      'Add New Facility',
      'Multiple Facility Management',
      'Staff Management',
      'Bookings',
      'Pricing & Availability',
      'Earnings & Settlements',
      'SISM Bay Generator',
      'Complaints & Disputes',
      'Integrations',
      'Settings',
    ];
    expect(partnerItems.map((i) => i.label)).toEqual(expectedLabels);
    expect(businessItems.map((i) => i.label)).toEqual(expectedLabels);

    const sismPartner = partnerItems.find(
      (i) => i.id === 'operator-sism-bay-generator'
    );
    const sismBusiness = businessItems.find(
      (i) => i.id === 'operator-sism-bay-generator'
    );
    expect(sismPartner?.path).toBe('/partner/sism/bay-generator');
    expect(sismBusiness?.path).toBe('/business/sism/bay-generator');

    for (const item of partnerItems) {
      expect(item.path.startsWith(BUSINESS_ROUTES.DASHBOARD)).toBe(true);
    }
    for (const item of businessItems) {
      expect(item.path.startsWith(BUSINESS_ROUTES.ALIAS_DASHBOARD)).toBe(true);
    }
  });

  it('defines the 14 required Admin Command Centre navigation entries with granular permissions', () => {
    expect(ADMIN_NAV_ITEMS.length).toBe(14);
    expect(ADMIN_NAV_ITEMS.map((i) => i.label)).toEqual([
      'Overview',
      'User Management',
      'Facility Management',
      'Booking Management',
      'Business Models',
      'Earnings & Settlements',
      'Vehicle Protection & Claims',
      'Feature Catalogue',
      'SPOTZA Connect',
      'Analytics & Reports',
      'Complaints & Support',
      'Admin Identity & Access Management',
      'System Monitoring',
      'Storage Management',
    ]);

    for (const item of ADMIN_NAV_ITEMS) {
      expect(item.path.startsWith(ADMIN_ROUTES.DASHBOARD)).toBe(true);
      expect(typeof item.requiredPermission).toBe('string');
    }
  });

  it('denies admin permissions when user does not hold the verified admin role', () => {
    const user = makeMockSupabaseUser({
      app_metadata: { admin_tier: 'principal_admin' },
    });
    const ctx = resolveAdminAccessContext(user, [
      'driver',
      'individual-owner',
      'business-partner',
    ]);

    expect(ctx.hasAdminAccess).toBe(false);
    expect(ctx.tier).toBeNull();
    expect(ctx.permissions).toEqual([]);
    expect(ctx.isPrincipalAdmin).toBe(false);
    expect(hasAdminPermission(ctx, 'admin.overview.view')).toBe(false);
  });

  it('prevents privilege escalation via client-writable user_metadata and defaults admin role cleanly', () => {
    const spoofAttemptUser = makeMockSupabaseUser({
      app_metadata: {},
      user_metadata: { admin_tier: 'principal_admin' },
    });
    const ctx = resolveAdminAccessContext(spoofAttemptUser, ['admin']);

    expect(ctx.hasAdminAccess).toBe(true);
    expect(ctx.tier).toBe('admin');
    expect(ctx.isPrincipalAdmin).toBe(false);
    expect(hasAdminPermission(ctx, 'admin.features.manage')).toBe(true);
    expect(hasAdminPermission(ctx, 'admin.iam.manage')).toBe(false);
    expect(hasAdminPermission(ctx, 'admin.business_models.manage')).toBe(false);
  });

  it('enforces the 5-tier Admin hierarchy and restricts IAM exclusively to Principal Admin', () => {
    const tiers: AdminTier[] = [
      'operational_staff',
      'admin',
      'head_admin',
      'c_suite_master_admin',
      'principal_admin',
    ];

    for (let i = 0; i < tiers.length - 1; i += 1) {
      expect(ADMIN_TIER_RANK[tiers[i + 1]]).toBeGreaterThan(
        ADMIN_TIER_RANK[tiers[i]]
      );
      expect(ADMIN_TIER_PERMISSIONS[tiers[i + 1]].length).toBeGreaterThan(
        ADMIN_TIER_PERMISSIONS[tiers[i]].length
      );
    }

    const staffCtx = resolveAdminAccessContext(
      makeMockSupabaseUser({ app_metadata: { admin_tier: 'operational_staff' } }),
      ['admin']
    );
    expect(hasAdminPermission(staffCtx, 'admin.bookings.manage')).toBe(true);
    expect(hasAdminPermission(staffCtx, 'admin.users.manage')).toBe(false);
    expect(hasAdminPermission(staffCtx, 'admin.iam.manage')).toBe(false);

    const cSuiteCtx = resolveAdminAccessContext(
      makeMockSupabaseUser({
        app_metadata: { admin_tier: 'c_suite_master_admin' },
      }),
      ['admin']
    );
    expect(hasAdminPermission(cSuiteCtx, 'admin.business_models.manage')).toBe(
      true
    );
    expect(hasAdminPermission(cSuiteCtx, 'admin.iam.manage')).toBe(false);

    const principalCtx = resolveAdminAccessContext(
      makeMockSupabaseUser({ app_metadata: { admin_tier: 'principal_admin' } }),
      ['admin']
    );
    expect(principalCtx.isPrincipalAdmin).toBe(true);
    for (const item of ADMIN_NAV_ITEMS) {
      expect(hasAdminPermission(principalCtx, item.requiredPermission)).toBe(
        true
      );
    }
  });
});
