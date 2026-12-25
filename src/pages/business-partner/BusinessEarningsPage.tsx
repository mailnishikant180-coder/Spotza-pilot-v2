import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { ArrowUpRight, ShieldCheck } from 'lucide-react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '@/src/app/AuthContext';
import {
  Alert,
  Badge,
  Button,
  Card,
  Container,
  EmptyState,
  Modal,
  Select,
  useOperatorFacilityContext,
} from '@/src/components';
import { BUSINESS_ROUTES } from '@/src/constants/routes';
import { formatCurrency as formatCurrencyStrict } from '@/src/pages/driver/utils/parkingFilters';

const formatCurrency = (amount: number, currency?: string): string =>
  formatCurrencyStrict(amount, currency === 'USD' ? 'USD' : 'INR');
import {
  addOwnerPayoutAccount,
  getHostEarningsLedger,
  submitOwnerPayoutRequest,
  type HostEarningsLedgerSummary,
} from '@/src/services';

interface BusinessPayoutAccount {
  id: string;
  accountType: 'bank_account' | 'upi_id';
  holderName: string;
  maskedNumber: string;
  isDefault: boolean;
}

const BUSINESS_ACCOUNTS: readonly BusinessPayoutAccount[] = [
  {
    id: 'b-acc-1',
    accountType: 'bank_account',
    holderName: 'Sample Commercial Parking Partner',
    maskedNumber: 'ICICI Bank •••• 9920',
    isDefault: true,
  },
];

export function BusinessEarningsPage() {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const dashboardRoute = pathname.startsWith(BUSINESS_ROUTES.ALIAS_DASHBOARD)
    ? BUSINESS_ROUTES.ALIAS_DASHBOARD
    : BUSINESS_ROUTES.DASHBOARD;

  const { authUser, isLiveBackend } = useAuth();
  const operatorCtx = useOperatorFacilityContext();
  const facilities = operatorCtx?.facilities ?? [];
  const activeBusinessProfileId = operatorCtx?.activeBusinessProfileId ?? null;

  const [scopeFilter, setScopeFilter] = useState<string>('all');
  const [liveLedger, setLiveLedger] =
    useState<HostEarningsLedgerSummary | null>(null);
  const [isLoadingLive, setIsLoadingLive] = useState(false);
  const [liveError, setLiveError] = useState<string | null>(null);

  const [selectedPayoutAccountId, setSelectedPayoutAccountId] = useState('');
  const [isAddAccountModalOpen, setIsAddAccountModalOpen] = useState(false);
  const [newAccHolder, setNewAccHolder] = useState('');
  const [newAccNum, setNewAccNum] = useState('');
  const [newBankName, setNewBankName] = useState('');

  const [accounts] = useState<BusinessPayoutAccount[]>(() => [
    ...BUSINESS_ACCOUNTS,
  ]);
  const [isWithdrawModalOpen, setIsWithdrawModalOpen] = useState(false);
  const [withdrawAmount, setWithdrawAmount] = useState('24500');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const scopedFacilityIds = useMemo(() => {
    const viewPermFacilities = facilities.filter(
      (b) =>
        b.effectivePermissions === 'full_owner' ||
        b.effectivePermissions.includes('view_performance')
    );
    if (scopeFilter === 'all') {
      return viewPermFacilities.map((b) => b.listing.id);
    }
    return viewPermFacilities
      .filter((b) => b.listing.id === scopeFilter)
      .map((b) => b.listing.id);
  }, [facilities, scopeFilter]);

  const loadLiveLedger = useCallback(async () => {
    if (!isLiveBackend || !authUser) {
      setLiveLedger(null);
      return;
    }

    setIsLoadingLive(true);
    setLiveError(null);
    const res = await getHostEarningsLedger(scopedFacilityIds, authUser.id);
    setIsLoadingLive(false);

    if (!res.ok) {
      setLiveError(res.error.message);
      return;
    }

    setLiveLedger(res.data);
    setWithdrawAmount(String(res.data.availableBalance));
    if (res.data.payoutAccounts.length > 0) {
      const def =
        res.data.payoutAccounts.find((a) => a.is_default) ??
        res.data.payoutAccounts[0];
      setSelectedPayoutAccountId(def.id);
    }
  }, [authUser, isLiveBackend, scopedFacilityIds]);

  useEffect(() => {
    void loadLiveLedger();
  }, [loadLiveLedger]);

  const perFacilityBreakdown = useMemo(() => {
    const map = new Map<
      string,
      {
        listingId: string;
        title: string;
        bookingCount: number;
        gross: number;
        commission: number;
        net: number;
        currency: string;
      }
    >();

    for (const bundle of facilities) {
      map.set(bundle.listing.id, {
        listingId: bundle.listing.id,
        title: bundle.listing.title,
        bookingCount: 0,
        gross: 0,
        commission: 0,
        net: 0,
        currency: 'INR',
      });
    }

    for (const entry of liveLedger?.entries ?? []) {
      const row = map.get(entry.listingId);
      if (!row) continue;
      row.bookingCount += 1;
      if (entry.paymentStatus === 'succeeded' || entry.paymentStatus === 'captured') {
        row.gross += entry.grossTotal;
        row.commission += entry.commissionDeduction;
        row.net += entry.netOwnerPayout;
      }
      row.currency = entry.currency;
    }

    return Array.from(map.values());
  }, [facilities, liveLedger?.entries]);

  // Sample fallback figures strictly for !isLiveBackend
  const demoTotalGmv = 142000;
  const demoCommissionDeducted = 11360;
  const demoNetEarnings = 130640;
  const demoAvailableBalance = 24500;
  const demoPendingSettlement = 12000;

  const totalGmv = isLiveBackend
    ? (liveLedger?.grossRevenue ?? 0)
    : demoTotalGmv;
  const commissionDeducted = isLiveBackend
    ? (liveLedger?.ownerCommissionTotal ?? 0)
    : demoCommissionDeducted;
  const netEarnings = isLiveBackend
    ? (liveLedger?.netOwnerEarnings ?? 0)
    : demoNetEarnings;
  const availableBalance = isLiveBackend
    ? (liveLedger?.availableBalance ?? 0)
    : demoAvailableBalance;
  const pendingSettlement = isLiveBackend
    ? (liveLedger?.pendingSettlementAmount ?? 0)
    : demoPendingSettlement;
  const activeCurrency = isLiveBackend ? (liveLedger?.currency ?? 'INR') : 'INR';

  const handleAddCorporateAccount = async (e: FormEvent) => {
    e.preventDefault();
    if (!newAccHolder.trim() || !newAccNum.trim()) {
      setModalError('Enter account holder name and account number or UPI ID.');
      return;
    }

    setIsSubmitting(true);
    const res = await addOwnerPayoutAccount({
      accountType: newAccNum.includes('@') ? 'upi_id' : 'bank_account',
      accountHolderName: newAccHolder.trim(),
      accountNumberMasked: newAccNum.trim(),
      bankName: newBankName.trim() || null,
      businessProfileId: activeBusinessProfileId,
      isDefault: (liveLedger?.payoutAccounts.length ?? 0) === 0,
    });
    setIsSubmitting(false);

    if (!res.ok) {
      setModalError(res.error.message);
      return;
    }

    setNewAccHolder('');
    setNewAccNum('');
    setNewBankName('');
    setModalError(null);
    setIsAddAccountModalOpen(false);
    setFeedback('Corporate payout destination saved (pending verification).');
    await loadLiveLedger();
  };

  const handleWithdraw = async () => {
    const amt = Number(withdrawAmount);
    if (!Number.isFinite(amt) || amt <= 0) {
      setModalError('Enter a valid withdrawal amount greater than 0.');
      return;
    }
    if (amt > availableBalance) {
      setModalError(
        `Payout cannot exceed available balance (${formatCurrency(availableBalance, activeCurrency)}).`
      );
      return;
    }

    if (isLiveBackend && authUser) {
      if (!selectedPayoutAccountId) {
        setModalError('Select or add a corporate payout account first.');
        return;
      }
      setIsSubmitting(true);
      const res = await submitOwnerPayoutRequest({
        payoutAccountId: selectedPayoutAccountId,
        businessProfileId: activeBusinessProfileId,
        requestedAmount: amt,
        currency: activeCurrency,
      });
      setIsSubmitting(false);

      if (!res.ok) {
        setModalError(res.error.message);
        return;
      }

      setModalError(null);
      setIsWithdrawModalOpen(false);
      setFeedback(
        `Corporate payout request ${res.data.reference_id} for ${formatCurrency(amt, activeCurrency)} submitted.`
      );
      await loadLiveLedger();
      return;
    }

    setModalError(null);
    setIsWithdrawModalOpen(false);
    setFeedback(
      `Preview payout request of ${formatCurrency(amt, 'INR')} recorded locally for ${accounts[0]?.maskedNumber}. Live bank transfers are not active yet.`
    );
  };

  return (
    <Container maxWidth="xl" className="space-y-8 py-6 sm:py-8">
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--spotza-border-subtle)] pb-6">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="success">Business Partner Portfolio</Badge>
            {!isLiveBackend && (
              <Badge variant="warning" showIcon={false}>
                Sample Ledger Preview
              </Badge>
            )}
          </div>
          <h1 className="text-2xl font-extrabold tracking-tight text-[var(--spotza-deep-forest)] sm:text-3xl">
            Business Earnings &amp; Multi-Property Payouts
          </h1>
          <p className="text-xs text-[var(--spotza-text-secondary)] sm:text-sm">
            {isLiveBackend
              ? 'Consolidated and per-facility commercial revenue, commissions, and corporate payouts.'
              : 'Consolidated sample revenue overview across commercial parking assets.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="primary"
            size="sm"
            leftIcon={<ArrowUpRight className="h-4 w-4" />}
            disabled={isLiveBackend && availableBalance <= 0}
            onClick={() => {
              setModalError(null);
              if (!isLiveBackend) setWithdrawAmount(String(demoAvailableBalance));
              setIsWithdrawModalOpen(true);
            }}
          >
            {isLiveBackend ? 'Request Corporate Payout' : 'Preview Corporate Withdrawal'}
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => navigate(dashboardRoute)}
          >
            Back to Business Dashboard
          </Button>
        </div>
      </header>

      {isLiveBackend && facilities.length > 0 && (
        <Card padding="md">
          <div className="max-w-md">
            <Select
              label="Financial Scope"
              options={[
                {
                  value: 'all',
                  label: `Consolidated Portfolio (${facilities.length} facilities)`,
                },
                ...facilities.map((b) => ({
                  value: b.listing.id,
                  label: `${b.listing.title} (${b.property.locality})`,
                })),
              ]}
              value={scopeFilter}
              onChange={(e) => setScopeFilter(e.target.value)}
            />
          </div>
        </Card>
      )}

      {!isLiveBackend && (
        <Alert variant="info" title="Sample Financial Data (Frontend Preview)">
          Commercial GMV, provisional commission estimates, and corporate payout
          balances below are placeholder figures for UI review until connected
          to Supabase.
        </Alert>
      )}

      {isLiveBackend && liveError && (
        <Alert variant="warning" title="Ledger Notice">
          {liveError}
        </Alert>
      )}

      {feedback && (
        <Alert variant="info" title="Payout Action Recorded">
          {feedback}
        </Alert>
      )}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card padding="md" className="border-[var(--spotza-emerald)]/30">
          <p className="text-xs font-bold text-[var(--spotza-text-secondary)]">
            Available Commercial Balance
          </p>
          <p className="mt-1 text-2xl font-extrabold tabular-nums text-[var(--spotza-deep-forest)]">
            {isLoadingLive
              ? '...'
              : formatCurrency(availableBalance, activeCurrency)}
          </p>
          <p className="mt-0.5 text-[11px] text-[var(--spotza-secondary-green)]">
            {isLiveBackend ? 'Available for corporate settlement' : 'Sample settled preview'}
          </p>
        </Card>

        <Card padding="md">
          <p className="text-xs font-bold text-[var(--spotza-text-secondary)]">
            Net Operator Earnings
          </p>
          <p className="mt-1 text-2xl font-extrabold tabular-nums text-[var(--spotza-deep-forest)]">
            {isLoadingLive
              ? '...'
              : formatCurrency(netEarnings, activeCurrency)}
          </p>
          <p className="mt-0.5 text-[11px] text-[var(--spotza-text-secondary)]">
            {scopeFilter === 'all'
              ? `Across ${scopedFacilityIds.length} authorized facilities`
              : 'Selected facility scope'}
          </p>
        </Card>

        <Card padding="md">
          <p className="text-xs font-bold text-[var(--spotza-text-secondary)]">
            Pending Settlements
          </p>
          <p className="mt-1 text-2xl font-extrabold tabular-nums text-[var(--spotza-deep-forest)]">
            {isLoadingLive
              ? '...'
              : formatCurrency(pendingSettlement, activeCurrency)}
          </p>
          <p className="mt-0.5 text-[11px] text-[var(--spotza-text-secondary)]">
            Pending capture clearing window
          </p>
        </Card>

        <Card padding="md">
          <p className="text-xs font-bold text-[var(--spotza-text-secondary)]">
            Total Gross GMV
          </p>
          <p className="mt-1 text-2xl font-extrabold tabular-nums text-[var(--spotza-deep-forest)]">
            {isLoadingLive ? '...' : formatCurrency(totalGmv, activeCurrency)}
          </p>
          <p className="mt-0.5 text-[11px] text-[var(--spotza-secondary-green)]">
            Commission deducted: {formatCurrency(commissionDeducted, activeCurrency)}
          </p>
        </Card>
      </div>

      {isLiveBackend && scopeFilter === 'all' && facilities.length > 0 && (
        <section aria-label="Per-facility revenue breakdown" className="space-y-4">
          <h2 className="text-lg font-bold text-[var(--spotza-deep-forest)]">
            Per-Facility Earnings Breakdown
          </h2>
          <Card padding="none">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs text-[var(--spotza-text-primary)]">
                <thead className="border-b border-[var(--spotza-border-subtle)] bg-[var(--spotza-warm-white)] font-bold text-[var(--spotza-deep-forest)]">
                  <tr>
                    <th className="px-6 py-3.5">Facility</th>
                    <th className="px-6 py-3.5">Bookings</th>
                    <th className="px-6 py-3.5">Gross GMV</th>
                    <th className="px-6 py-3.5">Commission</th>
                    <th className="px-6 py-3.5">Net Earnings</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--spotza-border-subtle)]">
                  {perFacilityBreakdown.map((row) => (
                    <tr key={row.listingId}>
                      <td className="px-6 py-4 font-bold text-[var(--spotza-deep-forest)]">
                        {row.title}
                      </td>
                      <td className="px-6 py-4 tabular-nums">{row.bookingCount}</td>
                      <td className="px-6 py-4 tabular-nums">
                        {formatCurrency(row.gross, row.currency)}
                      </td>
                      <td className="px-6 py-4 tabular-nums text-[var(--spotza-text-secondary)]">
                        {formatCurrency(row.commission, row.currency)}
                      </td>
                      <td className="px-6 py-4 font-extrabold tabular-nums text-[var(--spotza-emerald)]">
                        {formatCurrency(row.net, row.currency)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </section>
      )}

      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-bold text-[var(--spotza-deep-forest)]">
            Corporate Payout Accounts
          </h2>
          {isLiveBackend && (
            <Button
              variant="outline"
              size="sm"
              leftIcon={<ArrowUpRight className="h-4 w-4" />}
              onClick={() => {
                setModalError(null);
                setIsAddAccountModalOpen(true);
              }}
            >
              Add Corporate Bank / UPI
            </Button>
          )}
        </div>

        {isLiveBackend ? (
          (liveLedger?.payoutAccounts.length ?? 0) === 0 ? (
            <EmptyState
              title="No corporate payout account configured"
              description="Add a bank account or corporate UPI VPA to enable payout withdrawals."
            />
          ) : (
            <div className="grid gap-4 sm:grid-cols-2">
              {liveLedger?.payoutAccounts.map((acc) => (
                <Card key={acc.id} padding="md">
                  <div className="flex items-start justify-between">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <Badge
                          variant={acc.is_verified ? 'success' : 'warning'}
                          showIcon={false}
                        >
                          {acc.is_verified ? 'Verified' : 'Pending Verification'}
                        </Badge>
                        {acc.is_default && (
                          <Badge variant="info" showIcon={false}>
                            Default
                          </Badge>
                        )}
                      </div>
                      <p className="text-base font-bold text-[var(--spotza-deep-forest)]">
                        {acc.account_holder_name}
                      </p>
                      <p className="font-mono text-xs text-[var(--spotza-text-secondary)]">
                        {acc.account_number_masked}
                        {acc.bank_name ? ` · ${acc.bank_name}` : ''}
                      </p>
                    </div>
                    <ShieldCheck className="h-5 w-5 text-[var(--spotza-emerald)]" />
                  </div>
                </Card>
              ))}
            </div>
          )
        ) : (
          <div className="grid gap-4 sm:grid-cols-2">
            {accounts.map((acc) => (
              <Card key={acc.id} padding="md">
                <div className="flex items-start justify-between">
                  <div>
                    <Badge variant="success" showIcon={false}>
                      Sample Corporate Account
                    </Badge>
                    <p className="mt-2 text-base font-bold text-[var(--spotza-deep-forest)]">
                      {acc.holderName}
                    </p>
                    <p className="font-mono text-xs text-[var(--spotza-text-secondary)]">
                      {acc.maskedNumber}
                    </p>
                  </div>
                  <ShieldCheck className="h-5 w-5 text-[var(--spotza-emerald)]" />
                </div>
              </Card>
            ))}
          </div>
        )}
      </section>

      {isLiveBackend && (liveLedger?.payoutRequests.length ?? 0) > 0 && (
        <section className="space-y-4">
          <h2 className="text-lg font-bold text-[var(--spotza-deep-forest)]">
            Corporate Settlement Requests
          </h2>
          <Card padding="none">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs text-[var(--spotza-text-primary)]">
                <thead className="border-b border-[var(--spotza-border-subtle)] bg-[var(--spotza-warm-white)] font-bold text-[var(--spotza-deep-forest)]">
                  <tr>
                    <th className="px-6 py-3.5">Reference ID</th>
                    <th className="px-6 py-3.5">Request Date</th>
                    <th className="px-6 py-3.5">Amount</th>
                    <th className="px-6 py-3.5">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--spotza-border-subtle)]">
                  {liveLedger?.payoutRequests.map((pr) => (
                    <tr key={pr.id}>
                      <td className="px-6 py-4 font-mono font-bold text-[var(--spotza-deep-forest)]">
                        {pr.reference_id}
                      </td>
                      <td className="px-6 py-4 text-[var(--spotza-text-secondary)]">
                        {new Date(pr.created_at).toLocaleDateString()}
                      </td>
                      <td className="px-6 py-4 font-extrabold tabular-nums">
                        {formatCurrency(Number(pr.amount), pr.currency)}
                      </td>
                      <td className="px-6 py-4">
                        <Badge
                          variant={
                            pr.payout_status === 'successful'
                              ? 'success'
                              : pr.payout_status === 'failed'
                                ? 'error'
                                : 'warning'
                          }
                          showIcon={false}
                        >
                          {pr.payout_status}
                        </Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </section>
      )}

      <Modal
        isOpen={isAddAccountModalOpen}
        onClose={() => setIsAddAccountModalOpen(false)}
        title="Add Corporate Payout Account"
        description="Registered destinations remain pending until verified by finance operations."
        footer={
          <>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setIsAddAccountModalOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              form="add-corporate-payout-form"
              variant="primary"
              size="sm"
              isLoading={isSubmitting}
            >
              Save Destination
            </Button>
          </>
        }
      >
        <form
          id="add-corporate-payout-form"
          onSubmit={(e) => void handleAddCorporateAccount(e)}
          className="space-y-4"
        >
          {modalError && (
            <Alert variant="error" title="Validation Error">
              {modalError}
            </Alert>
          )}
          <div className="space-y-1.5">
            <label
              htmlFor="corp-payout-holder"
              className="block text-xs font-bold text-[var(--spotza-deep-forest)]"
            >
              Beneficiary Legal / Entity Name
            </label>
            <input
              id="corp-payout-holder"
              type="text"
              placeholder="e.g. MetroGate Parking Pvt Ltd"
              value={newAccHolder}
              onChange={(e) => setNewAccHolder(e.target.value)}
              className="w-full rounded-xl border border-[var(--spotza-border-subtle)] bg-[var(--spotza-white)] px-3 py-2 text-xs font-medium text-[var(--spotza-text-primary)] focus:border-[var(--spotza-emerald)] focus:outline-none"
            />
          </div>
          <div className="space-y-1.5">
            <label
              htmlFor="corp-payout-number"
              className="block text-xs font-bold text-[var(--spotza-deep-forest)]"
            >
              Masked Account Number or UPI VPA
            </label>
            <input
              id="corp-payout-number"
              type="text"
              placeholder="e.g. •••• 9920 or corp@icici"
              value={newAccNum}
              onChange={(e) => setNewAccNum(e.target.value)}
              className="w-full rounded-xl border border-[var(--spotza-border-subtle)] bg-[var(--spotza-white)] px-3 py-2 text-xs font-medium text-[var(--spotza-text-primary)] focus:border-[var(--spotza-emerald)] focus:outline-none"
            />
          </div>
          <div className="space-y-1.5">
            <label
              htmlFor="corp-payout-bank"
              className="block text-xs font-bold text-[var(--spotza-deep-forest)]"
            >
              Bank Name (optional)
            </label>
            <input
              id="corp-payout-bank"
              type="text"
              placeholder="e.g. ICICI Bank"
              value={newBankName}
              onChange={(e) => setNewBankName(e.target.value)}
              className="w-full rounded-xl border border-[var(--spotza-border-subtle)] bg-[var(--spotza-white)] px-3 py-2 text-xs font-medium text-[var(--spotza-text-primary)] focus:border-[var(--spotza-emerald)] focus:outline-none"
            />
          </div>
        </form>
      </Modal>

      <Modal
        isOpen={isWithdrawModalOpen}
        onClose={() => setIsWithdrawModalOpen(false)}
        title={isLiveBackend ? 'Request Corporate Withdrawal' : 'Preview Corporate Withdrawal'}
        description={`Available balance: ${formatCurrency(availableBalance, activeCurrency)}`}
        footer={
          <>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setIsWithdrawModalOpen(false)}
            >
              Cancel
            </Button>
            <Button
              variant="primary"
              size="sm"
              isLoading={isSubmitting}
              onClick={() => void handleWithdraw()}
            >
              {isLiveBackend ? 'Submit Payout Request' : 'Record Preview Transfer'}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          {modalError && (
            <Alert variant="error" title="Validation Error">
              {modalError}
            </Alert>
          )}
          {isLiveBackend && (
            <Select
              label="Corporate Destination"
              options={(liveLedger?.payoutAccounts ?? []).map((acc) => ({
                value: acc.id,
                label: `${acc.account_holder_name} (${acc.account_number_masked})`,
              }))}
              value={selectedPayoutAccountId}
              onChange={(e) => setSelectedPayoutAccountId(e.target.value)}
            />
          )}
          <div className="space-y-1.5">
            <label
              htmlFor="business-withdraw-amount"
              className="block text-xs font-bold text-[var(--spotza-deep-forest)]"
            >
              Withdrawal Amount ({activeCurrency})
            </label>
            <input
              id="business-withdraw-amount"
              type="number"
              min={1}
              max={availableBalance}
              value={withdrawAmount}
              onChange={(e) => setWithdrawAmount(e.target.value)}
              className="w-full rounded-xl border border-[var(--spotza-border-subtle)] bg-[var(--spotza-white)] px-3 py-2 text-xs font-extrabold tabular-nums text-[var(--spotza-deep-forest)] focus:border-[var(--spotza-emerald)] focus:outline-none"
            />
          </div>
          {!isLiveBackend && (
            <p className="text-xs text-[var(--spotza-text-secondary)]">
              Simulates recording a corporate payout request for (
              {accounts[0]?.maskedNumber}) in local state only.
            </p>
          )}
        </div>
      </Modal>
    </Container>
  );
}
