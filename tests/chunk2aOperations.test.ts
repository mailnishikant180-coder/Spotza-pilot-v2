import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  DRIVER_NAV_ITEMS,
  OWNER_NAV_ITEMS,
  getOperatorNavItems,
} from '../src/constants/navigation';
import {
  createParkingListing,
  isSensitiveListingEdit,
  resumeApprovedListing,
  upsertListingPricingRate,
} from '../src/services/listings/listingService';
import { validateWeeklyScheduleRows } from '../src/services/availability/availabilityService';
import {
  FACILITY_PERMISSION_CATALOG,
  normalizeAndValidateStaffPermissions,
  validateStaffAssignmentScope,
} from '../src/services/staff/staffService';
import { canHostTransitionComplaintStatus } from '../src/services/complaints/complaintService';
import { calculateAuthoritativeBookingQuote } from '../src/services/pricing/pricingEngine';
import type {
  DbFacilityPermission,
  ParkingListingRow,
} from '../src/types/database';

const M0017_SQL = readFileSync(
  join(
    process.cwd(),
    'supabase',
    'migrations',
    '0017_owner_operator_workflows_and_rls.sql'
  ),
  'utf8'
);

const ROUTER_TSX = readFileSync(
  join(process.cwd(), 'src', 'router', 'AppRouter.tsx'),
  'utf8'
);

function makeSampleListing(
  overrides: Partial<ParkingListingRow> = {}
): ParkingListingRow {
  return {
    id: 'lst-1',
    property_id: 'prop-1',
    owner_user_id: 'owner-1',
    title: 'Nehru Place Garage',
    description: 'Covered commercial garage',
    parking_category: 'commercial_structure',
    covered: true,
    total_capacity: 20,
    status: 'active',
    approved_at: '2026-12-10T00:00:00Z',
    approved_by: 'admin-1',
    submitted_for_approval_at: '2026-12-09T00:00:00Z',
    rejected_reason: null,
    self_parking_available: true,
    valet_available: false,
    booking_conditions: '',
    supported_vehicle_categories: ['car', 'suv'],
    created_at: '2026-12-09T00:00:00Z',
    updated_at: '2026-12-10T00:00:00Z',
    ...overrides,
  };
}

describe('SPOTZA Chunk 2A: Facility Approval & Governance', () => {
  it('blocks non-admin direct activation on listing creation', async () => {
    const res = await createParkingListing({
      property_id: 'prop-1',
      owner_user_id: 'owner-1',
      title: 'Test Facility',
      parking_category: 'private_bay',
      total_capacity: 2,
      status: 'active',
    });

    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.code).toBe('PERMISSION_DENIED');
      expect(res.error.details).toBe('LISTING_APPROVAL_REQUIRED');
    }
  });

  it('prevents resuming a paused listing that was never admin-approved', async () => {
    const unapproved = makeSampleListing({
      status: 'paused',
      approved_at: null,
    });
    const res = await resumeApprovedListing(unapproved);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.code).toBe('PERMISSION_DENIED');
      expect(res.error.details).toBe('LISTING_APPROVAL_REQUIRED');
    }
  });

  it('detects sensitive facility edits requiring admin re-approval vs safe non-sensitive edits', () => {
    const current = makeSampleListing();

    expect(
      isSensitiveListingEdit(current, {
        title: current.title,
        covered: current.covered,
        total_capacity: current.total_capacity,
      })
    ).toBe(false);

    expect(
      isSensitiveListingEdit(current, {
        total_capacity: 30,
      })
    ).toBe(true);

    expect(
      isSensitiveListingEdit(current, {
        valet_available: true,
      })
    ).toBe(true);

    expect(
      isSensitiveListingEdit(current, {
        supported_vehicle_categories: ['car'],
      })
    ).toBe(true);
  });
});

describe('SPOTZA Chunk 2A: Pricing & Availability Validation', () => {
  it('rejects negative pricing rates and inverted effective date windows', async () => {
    const negRes = await upsertListingPricingRate({
      listingId: 'lst-1',
      vehicleCategory: 'car',
      pricingUnit: 'hourly',
      amount: -50,
    });
    expect(negRes.ok).toBe(false);
    if (!negRes.ok) {
      expect(negRes.error.code).toBe('VALIDATION_ERROR');
    }

    const durRes = await upsertListingPricingRate({
      listingId: 'lst-1',
      vehicleCategory: 'car',
      pricingUnit: 'hourly',
      amount: 50,
      minimumDuration: 4,
      maximumDuration: 2,
    });
    expect(durRes.ok).toBe(false);
    if (!durRes.ok) {
      expect(durRes.error.code).toBe('VALIDATION_ERROR');
    }

    const winRes = await upsertListingPricingRate({
      listingId: 'lst-1',
      vehicleCategory: 'car',
      pricingUnit: 'daily',
      amount: 400,
      effectiveFrom: '2027-01-10T10:00:00Z',
      effectiveUntil: '2027-01-09T10:00:00Z',
    });
    expect(winRes.ok).toBe(false);
    if (!winRes.ok) {
      expect(winRes.error.code).toBe('VALIDATION_ERROR');
    }
  });

  it('rejects weekly availability exceeding total facility capacity or invalid time windows', () => {
    const badCapacity = validateWeeklyScheduleRows({
      totalCapacity: 20,
      rows: [
        {
          listing_id: 'lst-1',
          day_of_week: 1,
          opening_time: '08:00',
          closing_time: '20:00',
          available_capacity: 25,
          is_available: true,
        },
      ],
    });
    expect(typeof badCapacity).toBe('string');

    const badNegative = validateWeeklyScheduleRows({
      totalCapacity: 20,
      rows: [
        {
          listing_id: 'lst-1',
          day_of_week: 2,
          opening_time: '08:00',
          closing_time: '20:00',
          available_capacity: -1,
          is_available: true,
        },
      ],
    });
    expect(typeof badNegative).toBe('string');

    const badHours = validateWeeklyScheduleRows({
      totalCapacity: 20,
      rows: [
        {
          listing_id: 'lst-1',
          day_of_week: 3,
          opening_time: '22:00',
          closing_time: '08:00',
          available_capacity: 10,
          is_available: true,
        },
      ],
    });
    expect(typeof badHours).toBe('string');

    const valid = validateWeeklyScheduleRows({
      totalCapacity: 20,
      rows: [
        {
          listing_id: 'lst-1',
          day_of_week: 1,
          opening_time: '06:00',
          closing_time: '23:00',
          available_capacity: 15,
          is_available: true,
        },
      ],
    });
    expect(valid).toBe(null);
  });
});

describe('SPOTZA Chunk 2A: Operator Staff RBAC & Cross-Tenant Isolation', () => {
  it('defines the 10 expected facility-scoped permissions and filters unknown keys', () => {
    expect(FACILITY_PERMISSION_CATALOG.length).toBe(10);

    const valid = normalizeAndValidateStaffPermissions([
      'view_facility',
      'view_bookings',
      'view_facility',
    ]);
    expect(valid.ok).toBe(true);
    if (valid.ok) {
      expect(valid.data).toEqual(['view_facility', 'view_bookings']);
    }

    const empty = normalizeAndValidateStaffPermissions([]);
    expect(empty.ok).toBe(false);

    const bogus = normalizeAndValidateStaffPermissions([
      'super_admin_override' as unknown as DbFacilityPermission,
    ]);
    expect(bogus.ok).toBe(false);
  });

  it('rejects cross-operator facility permission assignment and non-owner staff privilege mutation', () => {
    const orgAFacilities = new Set(['lst-org-a-1', 'lst-org-a-2']);

    const crossOrg = validateStaffAssignmentScope({
      allowedOrganizationListingIds: orgAFacilities,
      assignments: [
        { listingId: 'lst-org-b-9', permissions: ['view_facility'] },
      ],
      callerIsOwner: true,
      callerUserId: 'owner-a',
      targetStaffUserId: 'staff-1',
    });
    expect(crossOrg.ok).toBe(false);
    if (!crossOrg.ok) {
      expect(crossOrg.error.code).toBe('PERMISSION_DENIED');
      expect(crossOrg.error.details).toBe('CROSS_OPERATOR_ASSIGNMENT_FORBIDDEN');
    }

    const emptyAssignments = validateStaffAssignmentScope({
      allowedOrganizationListingIds: orgAFacilities,
      assignments: [],
      callerIsOwner: true,
      callerUserId: 'owner-a',
      targetStaffUserId: 'staff-1',
    });
    expect(emptyAssignments.ok).toBe(false);

    const staffSelfEscalate = validateStaffAssignmentScope({
      allowedOrganizationListingIds: orgAFacilities,
      assignments: [
        { listingId: 'lst-org-a-1', permissions: ['edit_pricing'] },
      ],
      callerIsOwner: false,
      callerUserId: 'staff-1',
      targetStaffUserId: 'staff-1',
    });
    expect(staffSelfEscalate.ok).toBe(false);
    if (!staffSelfEscalate.ok) {
      expect(staffSelfEscalate.error.code).toBe('PERMISSION_DENIED');
      expect(staffSelfEscalate.error.details).toBe(
        'FORBIDDEN_STAFF_PRIVILEGE_ESCALATION'
      );
    }

    const allowed = validateStaffAssignmentScope({
      allowedOrganizationListingIds: orgAFacilities,
      assignments: [
        {
          listingId: 'lst-org-a-1',
          permissions: ['view_facility', 'view_bookings'],
        },
      ],
      callerIsOwner: true,
      callerUserId: 'owner-a',
      targetStaffUserId: 'staff-1',
    });
    expect(allowed.ok).toBe(true);
  });
});

describe('SPOTZA Chunk 2A: Complaints Governance', () => {
  it('allows hosts to respond or escalate open cases, and strictly blocks resolving, rejecting, closing, or editing settled cases', () => {
    expect(
      canHostTransitionComplaintStatus('submitted', 'response_submitted').ok
    ).toBe(true);
    expect(
      canHostTransitionComplaintStatus('under_review', 'escalated').ok
    ).toBe(true);

    const resolveAttempt = canHostTransitionComplaintStatus(
      'submitted',
      'resolved'
    );
    expect(resolveAttempt.ok).toBe(false);
    if (!resolveAttempt.ok) {
      expect(resolveAttempt.error.details).toBe('FORBIDDEN_ADMIN_RESOLUTION_ONLY');
    }

    expect(canHostTransitionComplaintStatus('submitted', 'rejected').ok).toBe(
      false
    );
    expect(canHostTransitionComplaintStatus('submitted', 'closed').ok).toBe(
      false
    );
    expect(
      canHostTransitionComplaintStatus('submitted', 'under_review').ok
    ).toBe(false);

    const lockedAttempt = canHostTransitionComplaintStatus(
      'resolved',
      'response_submitted'
    );
    expect(lockedAttempt.ok).toBe(false);
    if (!lockedAttempt.ok) {
      expect(lockedAttempt.error.details).toBe('COMPLAINT_LOCKED');
    }

    expect(canHostTransitionComplaintStatus('closed', 'escalated').ok).toBe(
      false
    );
  });
});

describe('SPOTZA Chunk 2A: Migration 0017 RLS, Triggers & Security Audit', () => {
  it('enables RLS on every new table and avoids FOR INSERT ... USING', () => {
    const newTables = [
      'public.operator_staff_memberships',
      'public.operator_staff_facility_permissions',
      'public.facility_complaints',
      'public.facility_complaint_responses',
    ];
    for (const tbl of newTables) {
      expect(M0017_SQL).toContain(`ALTER TABLE ${tbl} ENABLE ROW LEVEL SECURITY;`);
    }

    const invalidInsertPolicy =
      /CREATE\s+POLICY[\s\S]{0,200}?FOR\s+INSERT[\s\S]{0,200}?\bUSING\s*\(/i;
    expect(invalidInsertPolicy.test(M0017_SQL)).toBe(false);
  });

  it('pins search_path on all new functions and enforces database-level approval, availability, staff, and complaint protections', () => {
    expect(M0017_SQL).toContain('SET search_path = pg_catalog, public');
    expect(M0017_SQL).toContain('enforce_listing_approval_workflow');
    expect(M0017_SQL).toContain('reset_listing_approval_on_property_change');
    expect(M0017_SQL).toContain('upsert_listing_pricing_rate');
    expect(M0017_SQL).toContain('validate_parking_availability_mutation');
    expect(M0017_SQL).toContain('AVAILABILITY_CONFLICT_WITH_BOOKINGS');
    expect(M0017_SQL).toContain('validate_parking_blocked_date_mutation');
    expect(M0017_SQL).toContain('BLOCKED_DATE_CONFLICT_WITH_BOOKINGS');
    expect(M0017_SQL).toContain('CROSS_OPERATOR_ASSIGNMENT_FORBIDDEN');
    expect(M0017_SQL).toContain('public.has_facility_permission');
    expect(M0017_SQL).toContain('enforce_complaint_governance');
    expect(M0017_SQL).toContain('FORBIDDEN_ADMIN_RESOLUTION_ONLY');
    expect(M0017_SQL).toContain("'complaint-evidence'");
  });

  it('preserves Chunk 1 navigation, Admin IAM boundaries, and Authoritative Commission Engine behavior', () => {
    expect(DRIVER_NAV_ITEMS.length).toBe(8);
    expect(OWNER_NAV_ITEMS.length).toBe(8);
    expect(getOperatorNavItems(false).length).toBe(11);
    expect(getOperatorNavItems(true).length).toBe(11);

    // Chunk 2B IAM route placeholder must remain untouched in AppRouter
    expect(ROUTER_TSX).toContain('Admin Identity & Access Management');
    expect(ROUTER_TSX).toContain('admin.iam.manage');

    // Commission quote engine regression check
    const quote = calculateAuthoritativeBookingQuote({
      listingId: 'lst-1',
      ownerUserId: 'owner-1',
      city: 'Delhi',
      locality: 'Nehru Place',
      vehicleCategory: 'car',
      durationMode: 'hourly',
      startDatetime: '2027-01-15T10:00:00Z',
      endDatetime: '2027-01-15T12:00:00Z',
      rates: { hourlyRate: 100, currency: 'INR' },
    });
    expect(quote.ok).toBe(true);
    expect(quote.baseAmount).toBe(200);
    expect(quote.totalAmount).toBeGreaterThan(200);
  });
});
