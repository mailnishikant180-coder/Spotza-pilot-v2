import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  Building2,
  CalendarCheck,
  CheckCircle2,
  Clock,
  DollarSign,
  FileText,
  MessageSquare,
  Percent,
  RefreshCcw,
  Settings,
  Shield,
  Users,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '@/src/app/AuthContext';
import {
  Alert,
  Badge,
  Button,
  Card,
  Container,
  EmptyState,
  Input,
  Select,
} from '@/src/components';
import { ADMIN_ROUTES, AUTH_ROUTES } from '@/src/constants/routes';
import { formatCurrency as formatCurrencyStrict } from '@/src/pages/driver/utils/parkingFilters';
import {
  adminOperationsService,
  analyticsService,
  type AdminOverviewSnapshot,
  type PlatformAnalyticsSnapshot,
} from '@/src/services';
import type {
  BookingRow,
  BusinessProfileRow,
  CommissionRuleRow,
  FacilityComplaintRow,
  ManualBypassAuditRow,
  ParkingListingRow,
  ProfileRow,
  RefundRequestRow,
} from '@/src/types/database';
import { cn } from '@/src/utils/cn';

const formatCurrency = (amount: number, currency?: string): string =>
  formatCurrencyStrict(amount, currency === 'USD' ? 'USD' : 'INR');

type AdminModuleId =
  | 'overview'
  | 'users'
  | 'owners'
  | 'listings'
  | 'bookings'
  | 'commission'
  | 'disputes'
  | 'analytics'
  | 'settings';

const ADMIN_MODULE_TABS: ReadonlyArray<{ id: AdminModuleId; label: string }> = [
  { id: 'overview', label: 'Overview' },
  { id: 'users', label: 'Users & Drivers' },
  { id: 'owners', label: 'Owners & Partners' },
  { id: 'listings', label: 'Listing Review Queue' },
  { id: 'bookings', label: 'Bookings & Ledger' },
  { id: 'commission', label: 'Commission Rules' },
  { id: 'disputes', label: 'Disputes, Refunds & Audits' },
  { id: 'analytics', label: 'Analytics & Pilot' },
  { id: 'settings', label: 'Platform Settings' },
];

const SAMPLE_USERS = [
  {
    id: 'USR-1042',
    name: 'Aarav Sharma',
    role: 'Driver',
    city: 'Nehru Place, Delhi',
    status: 'Verified',
  },
  {
    id: 'USR-1048',
    name: 'Priya Nair',
    role: 'Individual Owner',
    city: 'Greater Kailash, Delhi',
    status: 'Pending KYC',
  },
  {
    id: 'USR-1054',
    name: 'MetroGate Commercial Hub',
    role: 'Business Partner',
    city: 'Connaught Place, Delhi',
    status: 'Verified',
  },
] as const;

const SAMPLE_LISTING_QUEUE = [
  {
    id: 'LST-301',
    title: 'Nehru Place Tower B Basement',
    operator: 'MetroGate Commercial Hub',
    bays: 42,
    rate: '₹80/hr',
    status: 'Pending Inspection',
  },
  {
    id: 'LST-302',
    title: 'Kalkaji Private Driveway Bay #2',
    operator: 'Rohan Malhotra',
    bays: 2,
    rate: '₹45/hr',
    status: 'Pending Photo Check',
  },
] as const;

export interface AdminDashboardProps {
  initialModule?: AdminModuleId;
}

export function AdminDashboard({
  initialModule = 'overview',
}: AdminDashboardProps = {}) {
  const navigate = useNavigate();
  const { authUser, isLiveBackend } = useAuth();
  const [activeModule, setActiveModule] =
    useState<AdminModuleId>(initialModule);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [feedback, setFeedback] = useState<{
    variant: 'success' | 'error' | 'info';
    message: string;
  } | null>(null);

  // Live datasets
  const [overview, setOverview] = useState<AdminOverviewSnapshot | null>(null);
  const [profiles, setProfiles] = useState<readonly ProfileRow[]>([]);
  const [partners, setPartners] = useState<readonly BusinessProfileRow[]>([]);
  const [listings, setListings] = useState<readonly ParkingListingRow[]>([]);
  const [bookings, setBookings] = useState<readonly BookingRow[]>([]);
  const [commissionRules, setCommissionRules] = useState<
    readonly CommissionRuleRow[]
  >([]);
  const [refundRequests, setRefundRequests] = useState<
    readonly RefundRequestRow[]
  >([]);
  const [complaints, setComplaints] = useState<readonly FacilityComplaintRow[]>(
    []
  );
  const [bypassAudits, setBypassAudits] = useState<
    readonly ManualBypassAuditRow[]
  >([]);
  const [analytics, setAnalytics] = useState<PlatformAnalyticsSnapshot | null>(
    null
  );

  // Commission form state
  const [ruleName, setRuleName] = useState('Nehru Place Standard');
  const [ruleCity, setRuleCity] = useState('New Delhi');
  const [ruleLocality, setRuleLocality] = useState('Nehru Place');
  const [ruleCommissionPct, setRuleCommissionPct] = useState('8');
  const [ruleTaxPct, setRuleTaxPct] = useState('18');
  const [rulePayer, setRulePayer] = useState<'driver' | 'owner' | 'split'>(
    'owner'
  );
  const [isSavingRule, setIsSavingRule] = useState(false);

  useEffect(() => {
    setActiveModule(initialModule);
  }, [initialModule]);

  const loadLiveAdminData = useCallback(async () => {
    setIsRefreshing(true);
    const analyticsRes = await analyticsService.getPlatformAnalytics();
    if (analyticsRes.ok) {
      setAnalytics(analyticsRes.data);
    }

    if (!isLiveBackend || !authUser) {
      setIsRefreshing(false);
      return;
    }

    const [
      overviewRes,
      profilesRes,
      partnersRes,
      listingsRes,
      bookingsRes,
      rulesRes,
      refundsRes,
      complaintsRes,
      auditsRes,
    ] = await Promise.all([
      adminOperationsService.fetchOverviewSnapshot(),
      adminOperationsService.listUserProfiles(),
      adminOperationsService.listBusinessPartners(),
      adminOperationsService.listListingsForReview(),
      adminOperationsService.listRecentBookings(),
      adminOperationsService.listCommissionRules(),
      adminOperationsService.listRefundRequests(),
      adminOperationsService.listComplaints(),
      adminOperationsService.listBypassAudits(),
    ]);

    if (overviewRes.ok) setOverview(overviewRes.data);
    if (profilesRes.ok) setProfiles(profilesRes.data);
    if (partnersRes.ok) setPartners(partnersRes.data);
    if (listingsRes.ok) setListings(listingsRes.data);
    if (bookingsRes.ok) setBookings(bookingsRes.data);
    if (rulesRes.ok) setCommissionRules(rulesRes.data);
    if (refundsRes.ok) setRefundRequests(refundsRes.data);
    if (complaintsRes.ok) setComplaints(complaintsRes.data);
    if (auditsRes.ok) setBypassAudits(auditsRes.data);

    setIsRefreshing(false);
  }, [authUser, isLiveBackend]);

  useEffect(() => {
    void loadLiveAdminData();
  }, [loadLiveAdminData]);

  const handleReviewListing = async (
    listingId: string,
    decision: 'approve' | 'reject' | 'suspend'
  ) => {
    setFeedback(null);
    const res = await adminOperationsService.reviewListing({
      listingId,
      decision,
    });
    if (!res.ok) {
      setFeedback({ variant: 'error', message: res.error.message });
      return;
    }
    setFeedback({
      variant: 'success',
      message: `Listing updated to "${res.data.status}".`,
    });
    await loadLiveAdminData();
  };

  const handleReviewRefund = async (
    refundId: string,
    decision: 'approve' | 'reject' | 'complete'
  ) => {
    setFeedback(null);
    const res = await adminOperationsService.reviewRefundRequest({
      refundId,
      decision,
      rejectionReason:
        decision === 'reject' ? 'Did not meet refund window criteria.' : undefined,
    });
    if (!res.ok) {
      setFeedback({ variant: 'error', message: res.error.message });
      return;
    }
    setFeedback({
      variant: 'success',
      message: `Refund status updated to "${res.data.refundStatus}".`,
    });
    await loadLiveAdminData();
  };

  const handleResolveComplaint = async (complaintId: string) => {
    setFeedback(null);
    const res = await adminOperationsService.updateComplaintStatus({
      complaintId,
      status: 'resolved',
      resolutionNotes: 'Resolved by SPOTZA Admin Operations.',
    });
    if (!res.ok) {
      setFeedback({ variant: 'error', message: res.error.message });
      return;
    }
    setFeedback({ variant: 'success', message: 'Complaint marked resolved.' });
    await loadLiveAdminData();
  };

  const handleResolveBypassAudit = async (auditId: string) => {
    setFeedback(null);
    const res = await adminOperationsService.resolveBypassAudit({
      auditId,
      status: 'resolved',
      notes: 'Cleared after central admin verification.',
    });
    if (!res.ok) {
      setFeedback({ variant: 'error', message: res.error.message });
      return;
    }
    setFeedback({
      variant: 'success',
      message: 'Manual gate bypass audit marked resolved.',
    });
    await loadLiveAdminData();
  };

  const handleSaveCommissionRule = async () => {
    setFeedback(null);
    if (!isLiveBackend) {
      setFeedback({
        variant: 'info',
        message: 'Connect Supabase to persist commission rules in PostgreSQL.',
      });
      return;
    }
    setIsSavingRule(true);
    const res = await adminOperationsService.upsertCommissionRule({
      ruleName,
      city: ruleCity,
      locality: ruleLocality,
      commissionPercent: Number(ruleCommissionPct) || 8,
      commissionPayer: rulePayer,
      taxPercent: Number(ruleTaxPct) || 18,
      isActive: true,
    });
    setIsSavingRule(false);
    if (!res.ok) {
      setFeedback({ variant: 'error', message: res.error.message });
      return;
    }
    setFeedback({
      variant: 'success',
      message: `Saved commission rule "${res.data.rule_name}" (${res.data.commission_percent}%).`,
    });
    await loadLiveAdminData();
  };

  return (
    <Container maxWidth="xl" className="space-y-8 py-8">
      {/* Header */}
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--spotza-border-subtle)] pb-6">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="success">SPOTZA Admin Control Centre</Badge>
            <Badge variant={isLiveBackend ? 'success' : 'warning'} showIcon={false}>
              {isLiveBackend ? 'Live RLS & Scoped IAM' : 'Demo Admin Preview'}
            </Badge>
          </div>
          <h1 className="text-2xl font-extrabold tracking-tight text-[var(--spotza-deep-forest)] sm:text-3xl">
            Operations &amp; Administration Dashboard
          </h1>
          <p className="text-xs text-[var(--spotza-text-secondary)] sm:text-sm">
            Active operator: {authUser?.email ?? 'admin@spotza.pilot'} · Pilot Target:
            Nehru Place (15 Jan 2027)
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            leftIcon={
              <RefreshCcw
                className={isRefreshing ? 'h-4 w-4 animate-spin' : 'h-4 w-4'}
              />
            }
            onClick={() => void loadLiveAdminData()}
          >
            Refresh Data
          </Button>
          <Button
            variant="primary"
            size="sm"
            leftIcon={<Settings className="h-4 w-4" />}
            onClick={() => navigate(ADMIN_ROUTES.FEATURES)}
          >
            Feature &amp; Map Controls
          </Button>
        </div>
      </header>

      {!isLiveBackend && (
        <Alert variant="warning" title="Demo Mode Preview">
          Live operational metrics require Supabase authentication and scoped admin
          assignments. Connect Supabase to execute approvals, refunds, and rules.
        </Alert>
      )}

      {feedback && (
        <Alert variant={feedback.variant} title="Admin Action">
          {feedback.message}
        </Alert>
      )}

      {/* Module Tabs */}
      <nav
        aria-label="Admin management modules"
        className="flex flex-wrap gap-2 rounded-2xl border border-[var(--spotza-border-subtle)] bg-[var(--spotza-white)] p-2"
      >
        {ADMIN_MODULE_TABS.map((tab) => {
          const active = activeModule === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveModule(tab.id)}
              aria-current={active ? 'page' : undefined}
              className={cn(
                'rounded-xl px-3 py-2 text-xs font-semibold transition-colors',
                'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--spotza-emerald)]',
                active
                  ? 'bg-[var(--spotza-deep-forest)] text-[var(--spotza-white)]'
                  : 'text-[var(--spotza-text-secondary)] hover:bg-[var(--spotza-warm-white)] hover:text-[var(--spotza-deep-forest)]'
              )}
            >
              {tab.label}
            </button>
          );
        })}
      </nav>

      {/* Live / Sample Metrics Grid */}
      <section
        aria-label="Platform metrics"
        className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4"
      >
        <Card padding="md" className="border-[var(--spotza-emerald)]/30">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-xs font-bold text-[var(--spotza-text-secondary)]">
                Registered Accounts
              </p>
              <p className="mt-1 text-2xl font-extrabold text-[var(--spotza-deep-forest)]">
                {isLiveBackend ? overview?.totalUsers ?? 0 : 'Demo (1,428)'}
              </p>
              <p className="mt-0.5 text-[11px] text-[var(--spotza-secondary-green)]">
                {isLiveBackend
                  ? `${overview?.totalBusinessPartners ?? 0} business partners`
                  : 'Sample placeholder count'}
              </p>
            </div>
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[var(--spotza-mint)]">
              <Users className="h-5 w-5 text-[var(--spotza-emerald)]" />
            </div>
          </div>
        </Card>

        <Card padding="md" className="border-[var(--spotza-emerald)]/30">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-xs font-bold text-[var(--spotza-text-secondary)]">
                Facilities &amp; Review Queue
              </p>
              <p className="mt-1 text-2xl font-extrabold text-[var(--spotza-deep-forest)]">
                {isLiveBackend
                  ? `${overview?.activeListings ?? 0} / ${overview?.totalListings ?? 0}`
                  : 'Demo (312 / 340)'}
              </p>
              <p className="mt-0.5 text-[11px] text-[var(--spotza-secondary-green)]">
                {isLiveBackend
                  ? `${overview?.pendingListings ?? 0} pending review`
                  : 'Sample placeholder queue'}
              </p>
            </div>
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[var(--spotza-mint)]">
              <Building2 className="h-5 w-5 text-[var(--spotza-emerald)]" />
            </div>
          </div>
        </Card>

        <Card padding="md" className="border-[var(--spotza-emerald)]/30">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-xs font-bold text-[var(--spotza-text-secondary)]">
                Reservations &amp; Active Gates
              </p>
              <p className="mt-1 text-2xl font-extrabold text-[var(--spotza-deep-forest)]">
                {isLiveBackend ? overview?.totalBookings ?? 0 : 'Demo (4,890)'}
              </p>
              <p className="mt-0.5 text-[11px] text-[var(--spotza-secondary-green)]">
                {isLiveBackend
                  ? `${overview?.confirmedOrActiveBookings ?? 0} confirmed or active`
                  : 'Sample placeholder volume'}
              </p>
            </div>
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[var(--spotza-mint)]">
              <CalendarCheck className="h-5 w-5 text-[var(--spotza-emerald)]" />
            </div>
          </div>
        </Card>

        <Card padding="md" className="border-[var(--spotza-emerald)]/30">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-xs font-bold text-[var(--spotza-text-secondary)]">
                Captured &amp; Settled Volume
              </p>
              <p className="mt-1 text-2xl font-extrabold text-[var(--spotza-deep-forest)]">
                {isLiveBackend
                  ? formatCurrency(overview?.grossCapturedAmount ?? 0, 'INR')
                  : formatCurrency(198400, 'INR')}
              </p>
              <p className="mt-0.5 text-[11px] text-[var(--spotza-secondary-green)]">
                {isLiveBackend
                  ? `${overview?.pendingRefundRequests ?? 0} refunds · ${overview?.pendingBypassAudits ?? 0} bypass audits`
                  : 'Sample placeholder estimate'}
              </p>
            </div>
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[var(--spotza-mint)]">
              <DollarSign className="h-5 w-5 text-[var(--spotza-emerald)]" />
            </div>
          </div>
        </Card>
      </section>

      {/* Commission Rules */}
      {activeModule === 'commission' && (
        <Card
          padding="lg"
          header={
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Percent className="h-5 w-5 text-[var(--spotza-emerald)]" />
                <h2 className="text-base font-bold text-[var(--spotza-deep-forest)]">
                  Platform Commission &amp; Fee Rules
                </h2>
              </div>
              <Badge variant={isLiveBackend ? 'success' : 'warning'} showIcon={false}>
                {isLiveBackend ? 'PostgreSQL Persisted' : 'Demo Preview'}
              </Badge>
            </div>
          }
        >
          <div className="space-y-6">
            <div className="grid gap-4 sm:grid-cols-3">
              <Input
                label="Rule Name *"
                value={ruleName}
                onChange={(e) => setRuleName(e.target.value)}
              />
              <Input
                label="City Scope"
                value={ruleCity}
                onChange={(e) => setRuleCity(e.target.value)}
              />
              <Input
                label="Locality Scope"
                value={ruleLocality}
                onChange={(e) => setRuleLocality(e.target.value)}
              />
              <Input
                label="Commission (%)"
                type="number"
                value={ruleCommissionPct}
                onChange={(e) => setRuleCommissionPct(e.target.value)}
              />
              <Input
                label="GST / Tax (%)"
                type="number"
                value={ruleTaxPct}
                onChange={(e) => setRuleTaxPct(e.target.value)}
              />
              <Select
                label="Commission Payer"
                options={[
                  { value: 'owner', label: 'Owner / Partner Pays' },
                  { value: 'driver', label: 'Driver Fee' },
                  { value: 'split', label: '50 / 50 Split' },
                ]}
                value={rulePayer}
                onChange={(e) =>
                  setRulePayer(e.target.value as 'driver' | 'owner' | 'split')
                }
              />
            </div>

            <Button
              variant="primary"
              size="sm"
              isLoading={isSavingRule}
              onClick={() => void handleSaveCommissionRule()}
            >
              Save Commission Rule
            </Button>

            {commissionRules.length > 0 && (
              <div className="space-y-2 pt-2">
                {commissionRules.map((r) => (
                  <div
                    key={r.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--spotza-border-subtle)] bg-[var(--spotza-warm-white)] p-3 text-xs"
                  >
                    <div>
                      <p className="font-bold text-[var(--spotza-deep-forest)]">
                        {r.rule_name} ({r.city ?? 'Global'} · {r.locality ?? 'All'})
                      </p>
                      <p className="text-[var(--spotza-text-secondary)]">
                        {r.commission_percent}% · Payer: {r.commission_payer} · Tax: {r.tax_percent}%
                      </p>
                    </div>
                    <Badge variant={r.is_active ? 'success' : 'default'} showIcon={false}>
                      {r.is_active ? 'Active' : 'Inactive'}
                    </Badge>
                  </div>
                ))}
              </div>
            )}
          </div>
        </Card>
      )}

      {/* Users & Owners */}
      {(activeModule === 'users' || activeModule === 'owners') && (
        <Card
          padding="lg"
          header={
            <h2 className="text-base font-bold text-[var(--spotza-deep-forest)]">
              {activeModule === 'users'
                ? 'Registered User Profiles'
                : 'Business Partners & Operators'}
            </h2>
          }
        >
          <div className="space-y-3">
            {isLiveBackend ? (
              activeModule === 'users' ? (
                profiles.length === 0 ? (
                  <EmptyState
                    compact
                    title="No user profiles returned"
                    description="Check scoped admin permissions (admin.users.manage) or wait for user signups."
                  />
                ) : (
                  profiles.map((u) => (
                    <div
                      key={u.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--spotza-border-subtle)] bg-[var(--spotza-warm-white)] p-3 text-sm"
                    >
                      <div>
                        <p className="font-bold text-[var(--spotza-deep-forest)]">
                          {u.full_name || 'SPOTZA User'}
                        </p>
                        <p className="text-xs text-[var(--spotza-text-secondary)]">
                          {u.email ?? 'No email'} · {u.phone ?? 'No phone'}
                        </p>
                      </div>
                      <Badge variant={u.account_status === 'active' ? 'success' : 'warning'} showIcon={false}>
                        {u.account_status}
                      </Badge>
                    </div>
                  ))
                )
              ) : partners.length === 0 ? (
                <EmptyState
                  compact
                  title="No business partners loaded"
                  description="Partner profiles appear here once commercial organizations register."
                />
              ) : (
                partners.map((p) => (
                  <div
                    key={p.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--spotza-border-subtle)] bg-[var(--spotza-warm-white)] p-3 text-sm"
                  >
                    <div>
                      <p className="font-bold text-[var(--spotza-deep-forest)]">
                        {p.business_name} ({p.business_type})
                      </p>
                      <p className="text-xs text-[var(--spotza-text-secondary)]">
                        {p.contact_email} · {p.contact_phone}
                      </p>
                    </div>
                    <Badge variant={p.business_status === 'active' ? 'success' : 'warning'} showIcon={false}>
                      {p.business_status}
                    </Badge>
                  </div>
                ))
              )
            ) : (
              SAMPLE_USERS.filter((u) =>
                activeModule === 'owners' ? u.role !== 'Driver' : true
              ).map((user) => (
                <div
                  key={user.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--spotza-border-subtle)] bg-[var(--spotza-warm-white)] p-4 text-sm"
                >
                  <div>
                    <p className="font-bold text-[var(--spotza-deep-forest)]">
                      {user.name} ({user.id})
                    </p>
                    <p className="text-xs text-[var(--spotza-text-secondary)]">
                      {user.role} · {user.city}
                    </p>
                  </div>
                  <Badge variant="warning" showIcon={false}>
                    Demo: {user.status}
                  </Badge>
                </div>
              ))
            )}
          </div>
        </Card>
      )}

      {/* Listing Approval Queue */}
      {activeModule === 'listings' && (
        <Card
          padding="lg"
          header={
            <h2 className="text-base font-bold text-[var(--spotza-deep-forest)]">
              Parking Facility Approval &amp; Governance Queue
            </h2>
          }
        >
          <div className="space-y-3">
            {isLiveBackend ? (
              listings.length === 0 ? (
                <EmptyState
                  compact
                  title="No listings visible in current scope"
                  description="Listings submitted by owners/partners for approval appear here."
                />
              ) : (
                listings.map((l) => (
                  <div
                    key={l.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--spotza-border-subtle)] bg-[var(--spotza-warm-white)] p-4 text-sm"
                  >
                    <div>
                      <p className="font-bold text-[var(--spotza-deep-forest)]">
                        {l.title}
                      </p>
                      <p className="text-xs text-[var(--spotza-text-secondary)]">
                        {l.parking_category} · {l.total_capacity} bays · Status: {l.status}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge
                        variant={
                          l.status === 'active'
                            ? 'success'
                            : l.status === 'pending_approval'
                              ? 'warning'
                              : 'default'
                        }
                        showIcon={false}
                      >
                        {l.status}
                      </Badge>
                      {l.status !== 'active' && (
                        <Button
                          variant="primary"
                          size="sm"
                          onClick={() => void handleReviewListing(l.id, 'approve')}
                        >
                          Approve
                        </Button>
                      )}
                      {l.status === 'pending_approval' && (
                        <Button
                          variant="danger"
                          size="sm"
                          onClick={() => void handleReviewListing(l.id, 'reject')}
                        >
                          Reject
                        </Button>
                      )}
                    </div>
                  </div>
                ))
              )
            ) : (
              SAMPLE_LISTING_QUEUE.map((listing) => (
                <div
                  key={listing.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--spotza-border-subtle)] bg-[var(--spotza-warm-white)] p-4 text-sm"
                >
                  <div>
                    <p className="font-bold text-[var(--spotza-deep-forest)]">
                      {listing.title}
                    </p>
                    <p className="text-xs text-[var(--spotza-text-secondary)]">
                      Operator: {listing.operator} · {listing.bays} bays · {listing.rate}
                    </p>
                  </div>
                  <Badge variant="warning" showIcon={false}>
                    Demo: {listing.status}
                  </Badge>
                </div>
              ))
            )}
          </div>
        </Card>
      )}

      {/* Bookings & Ledger */}
      {activeModule === 'bookings' && (
        <Card
          padding="lg"
          header={
            <h2 className="text-base font-bold text-[var(--spotza-deep-forest)]">
              Platform Reservations &amp; Settlement Ledger
            </h2>
          }
        >
          <div className="space-y-3">
            {isLiveBackend ? (
              bookings.length === 0 ? (
                <EmptyState
                  compact
                  title="No bookings found"
                  description="Reservations made across authorized scopes appear here."
                />
              ) : (
                bookings.map((b) => (
                  <div
                    key={b.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--spotza-border-subtle)] bg-[var(--spotza-warm-white)] p-3 text-xs"
                  >
                    <div>
                      <p className="font-mono font-bold text-[var(--spotza-deep-forest)]">
                        {b.booking_reference} · {b.vehicle_category}
                      </p>
                      <p className="text-[var(--spotza-text-secondary)]">
                        {new Date(b.start_datetime).toLocaleString()} · Method:{' '}
                        {b.payment_method ?? 'pending'}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <Badge variant="info" showIcon={false}>
                        {b.booking_status} / {b.payment_status}
                      </Badge>
                      <span className="font-extrabold tabular-nums">
                        {formatCurrency(Number(b.total_amount), b.currency)}
                      </span>
                    </div>
                  </div>
                ))
              )
            ) : (
              <p className="text-sm text-[var(--spotza-text-secondary)]">
                Connect Supabase to view live reservation ledger rows.
              </p>
            )}
          </div>
        </Card>
      )}

      {/* Disputes, Refunds & Manual Bypass Audits */}
      {activeModule === 'disputes' && (
        <div className="space-y-6">
          <Card
            padding="lg"
            header={
              <h2 className="text-base font-bold text-[var(--spotza-deep-forest)]">
                Refund Requests ({refundRequests.length})
              </h2>
            }
          >
            {refundRequests.length === 0 ? (
              <EmptyState
                compact
                title="No pending refund requests"
                description="Driver refund claims submitted from My Bookings appear here for approval."
              />
            ) : (
              <div className="space-y-3">
                {refundRequests.map((r) => (
                  <div
                    key={r.refund_id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--spotza-border-subtle)] bg-[var(--spotza-warm-white)] p-3 text-xs"
                  >
                    <div>
                      <p className="font-bold text-[var(--spotza-deep-forest)]">
                        {formatCurrency(Number(r.requested_amount), 'INR')} · {r.refund_status}
                      </p>
                      <p className="text-[var(--spotza-text-secondary)]">
                        Reason: {r.cancellation_reason}
                      </p>
                    </div>
                    <div className="flex gap-2">
                      {r.refund_status === 'refund_requested' && (
                        <>
                          <Button
                            variant="primary"
                            size="sm"
                            onClick={() => void handleReviewRefund(r.refund_id, 'approve')}
                          >
                            Approve
                          </Button>
                          <Button
                            variant="danger"
                            size="sm"
                            onClick={() => void handleReviewRefund(r.refund_id, 'reject')}
                          >
                            Reject
                          </Button>
                        </>
                      )}
                      {r.refund_status === 'admin_approved' && (
                        <Button
                          variant="primary"
                          size="sm"
                          onClick={() => void handleReviewRefund(r.refund_id, 'complete')}
                        >
                          Mark Refund Completed
                        </Button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>

          <Card
            padding="lg"
            header={
              <h2 className="text-base font-bold text-[var(--spotza-deep-forest)]">
                Flagged Manual Gate Bypass Audits ({bypassAudits.length})
              </h2>
            }
          >
            {bypassAudits.length === 0 ? (
              <EmptyState
                compact
                title="No manual bypass audits recorded"
                description="Staff gate overrides flag Business Partners and Central Admin here."
              />
            ) : (
              <div className="space-y-3">
                {bypassAudits.map((a) => (
                  <div
                    key={a.audit_id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--spotza-border-subtle)] bg-[var(--spotza-warm-white)] p-3 text-xs"
                  >
                    <div>
                      <p className="font-bold text-[var(--spotza-deep-forest)]">
                        {a.coupon_reference} · {a.vehicle_registration} ({a.action_type})
                      </p>
                      <p className="text-[var(--spotza-text-secondary)]">
                        {a.reason_category} · {a.written_explanation ?? 'No notes'}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <Badge
                        variant={a.investigation_status === 'resolved' ? 'success' : 'warning'}
                        showIcon={false}
                      >
                        {a.investigation_status}
                      </Badge>
                      {a.investigation_status !== 'resolved' && (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => void handleResolveBypassAudit(a.audit_id)}
                        >
                          Resolve Audit
                        </Button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>

          <Card
            padding="lg"
            header={
              <h2 className="text-base font-bold text-[var(--spotza-deep-forest)]">
                Facility Complaints ({complaints.length})
              </h2>
            }
          >
            {complaints.length === 0 ? (
              <EmptyState
                compact
                title="No complaints filed"
                description="Customer and operator facility complaints appear here."
              />
            ) : (
              <div className="space-y-3">
                {complaints.map((c) => (
                  <div
                    key={c.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--spotza-border-subtle)] bg-[var(--spotza-warm-white)] p-3 text-xs"
                  >
                    <div>
                      <p className="font-bold text-[var(--spotza-deep-forest)]">
                        {c.complaint_reference} — {c.subject}
                      </p>
                      <p className="text-[var(--spotza-text-secondary)]">
                        {c.category} · Status: {c.status}
                      </p>
                    </div>
                    {c.status !== 'resolved' && c.status !== 'closed' && (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => void handleResolveComplaint(c.id)}
                      >
                        Resolve
                      </Button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      )}

      {/* Analytics & Nehru Place / Kalkaji Pilot Corridors */}
      {activeModule === 'analytics' && analytics && (
        <div className="space-y-6">
          <Card
            padding="lg"
            header={
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <BarChart3 className="h-5 w-5 text-[var(--spotza-emerald)]" />
                  <h2 className="text-base font-bold text-[var(--spotza-deep-forest)]">
                    Honest Pilot Analytics &amp; Corridor Performance
                  </h2>
                </div>
                <Badge
                  variant={analytics.overallAccuracy === 'actual' ? 'success' : 'warning'}
                  showIcon={false}
                >
                  Data Source: {analytics.overallAccuracy.toUpperCase()}
                </Badge>
              </div>
            }
          >
            <div className="space-y-6">
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                {analytics.kpis.map((kpi) => (
                  <div
                    key={kpi.label}
                    className="rounded-xl border border-[var(--spotza-border-subtle)] bg-[var(--spotza-warm-white)] p-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-[var(--spotza-text-secondary)]">
                        {kpi.label}
                      </span>
                      <Badge
                        variant={
                          kpi.accuracy === 'actual'
                            ? 'success'
                            : kpi.accuracy === 'estimated'
                              ? 'warning'
                              : 'default'
                        }
                        showIcon={false}
                      >
                        {kpi.accuracy}
                      </Badge>
                    </div>
                    <p className="mt-2 text-xl font-extrabold text-[var(--spotza-deep-forest)]">
                      {kpi.value === null ? 'Unavailable' : String(kpi.value)}
                    </p>
                    <p className="mt-1 text-[11px] text-[var(--spotza-text-secondary)]">
                      {kpi.sourceNote}
                    </p>
                  </div>
                ))}
              </div>

              <div className="space-y-3">
                <h3 className="text-sm font-bold text-[var(--spotza-deep-forest)]">
                  Pilot Expansion Corridors (Nehru Place 15 Jan 2027 → Kalkaji → NCR)
                </h3>
                {analytics.corridors.map((c) => (
                  <div
                    key={c.corridorName}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--spotza-border-subtle)] bg-[var(--spotza-warm-white)] p-3 text-xs"
                  >
                    <div>
                      <p className="font-bold text-[var(--spotza-deep-forest)]">
                        {c.corridorName} · {c.phase}
                      </p>
                      <p className="text-[var(--spotza-text-secondary)]">
                        {c.activeListingsCount} active listings · {c.totalCapacityBays} bays ·{' '}
                        {c.confirmedBookingsCount} bookings
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="font-extrabold tabular-nums">
                        {formatCurrency(c.grossBookingVolumeInr, 'INR')}
                      </span>
                      <Badge variant={c.accuracy === 'actual' ? 'success' : 'default'} showIcon={false}>
                        {c.accuracy}
                      </Badge>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </Card>
        </div>
      )}

      {/* Settings */}
      {activeModule === 'settings' && (
        <Card
          padding="lg"
          header={
            <h2 className="text-base font-bold text-[var(--spotza-deep-forest)]">
              Platform Settings &amp; Feature Controls
            </h2>
          }
        >
          <div className="flex flex-wrap items-center justify-between gap-4 text-sm text-[var(--spotza-text-secondary)]">
            <p>
              Manage paid map provider flags, geocoding API cost controls, and
              runtime feature flags via Feature &amp; Map Controls.
            </p>
            <Button
              variant="primary"
              size="sm"
              onClick={() => navigate(ADMIN_ROUTES.FEATURES)}
            >
              Open Feature &amp; Map Controls
            </Button>
          </div>
        </Card>
      )}

      {/* Operational Modules Quick Grid */}
      <section aria-label="Administrative modules" className="space-y-4">
        <h2 className="text-lg font-bold text-[var(--spotza-deep-forest)]">
          Administrative Management Modules
        </h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <Card
            padding="md"
            className="cursor-pointer transition-all hover:border-[var(--spotza-emerald)] hover:shadow-sm"
            onClick={() => navigate(ADMIN_ROUTES.FEATURES)}
          >
            <div className="flex items-center gap-3">
              <Shield className="h-5 w-5 text-[var(--spotza-emerald)]" />
              <div>
                <h3 className="text-sm font-bold text-[var(--spotza-deep-forest)]">
                  Feature &amp; Map Controls
                </h3>
                <p className="text-xs text-[var(--spotza-text-secondary)]">
                  Fail-closed map &amp; geocoding flags
                </p>
              </div>
            </div>
          </Card>

          <Card
            padding="md"
            className="cursor-pointer transition-all hover:border-[var(--spotza-emerald)] hover:shadow-sm"
            onClick={() => navigate(ADMIN_ROUTES.CONNECT)}
          >
            <div className="flex items-center gap-3">
              <FileText className="h-5 w-5 text-[var(--spotza-emerald)]" />
              <div>
                <h3 className="text-sm font-bold text-[var(--spotza-deep-forest)]">
                  SPOTZA Connect &amp; Hardware
                </h3>
                <p className="text-xs text-[var(--spotza-text-secondary)]">
                  ANPR, boom barriers, EV OCPP &amp; webhooks
                </p>
              </div>
            </div>
          </Card>

          <Card
            padding="md"
            className="cursor-pointer transition-all hover:border-[var(--spotza-emerald)] hover:shadow-sm"
            onClick={() => navigate(ADMIN_ROUTES.MONITORING)}
          >
            <div className="flex items-center gap-3">
              <Clock className="h-5 w-5 text-[var(--spotza-emerald)]" />
              <div>
                <h3 className="text-sm font-bold text-[var(--spotza-deep-forest)]">
                  System &amp; Pilot Monitoring
                </h3>
                <p className="text-xs text-[var(--spotza-text-secondary)]">
                  Webhook ledger &amp; Jan 2027 readiness
                </p>
              </div>
            </div>
          </Card>

          <Card
            padding="md"
            className="cursor-pointer transition-all hover:border-[var(--spotza-emerald)] hover:shadow-sm"
            onClick={() => navigate(ADMIN_ROUTES.CLAIMS)}
          >
            <div className="flex items-center gap-3">
              <AlertTriangle className="h-5 w-5 text-[var(--spotza-emerald)]" />
              <div>
                <h3 className="text-sm font-bold text-[var(--spotza-deep-forest)]">
                  Claims, Disputes &amp; Bypass Audits
                </h3>
                <p className="text-xs text-[var(--spotza-text-secondary)]">
                  Damage claims &amp; manual override reviews
                </p>
              </div>
            </div>
          </Card>

          <Card
            padding="md"
            className="cursor-pointer transition-all hover:border-[var(--spotza-emerald)] hover:shadow-sm"
            onClick={() => navigate(ADMIN_ROUTES.BUSINESS_MODELS)}
          >
            <div className="flex items-center gap-3">
              <MessageSquare className="h-5 w-5 text-[var(--spotza-emerald)]" />
              <div>
                <h3 className="text-sm font-bold text-[var(--spotza-deep-forest)]">
                  SPOTZA Commercial Models
                </h3>
                <p className="text-xs text-[var(--spotza-text-secondary)]">
                  Marketplace &amp; SaaS boundary governance
                </p>
              </div>
            </div>
          </Card>

          <Card
            padding="md"
            className="cursor-pointer transition-all hover:border-[var(--spotza-emerald)] hover:shadow-sm"
            onClick={() => navigate(AUTH_ROUTES.ROLE_SELECTION)}
          >
            <div className="flex items-center gap-3">
              <CheckCircle2 className="h-5 w-5 text-[var(--spotza-emerald)]" />
              <div>
                <h3 className="text-sm font-bold text-[var(--spotza-deep-forest)]">
                  Switch Role / Context
                </h3>
                <p className="text-xs text-[var(--spotza-text-secondary)]">
                  Inspect Driver, Owner, or Partner views
                </p>
              </div>
            </div>
          </Card>
        </div>
      </section>
    </Container>
  );
}
