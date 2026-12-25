import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { ArrowUpRight, ShieldCheck } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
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
} from '@/src/components';
import { OWNER_ROUTES } from '@/src/constants/routes';
import { formatCurrency as formatCurrencyStrict } from '@/src/pages/driver/utils/parkingFilters';

const formatCurrency = (amount: number, currency?: string): string =>
  formatCurrencyStrict(amount, currency === 'USD' ? 'USD' : 'INR');
import {
  addOwnerPayoutAccount,
  getAuthorizedFacilityPortfolio,
  getHostEarningsLedger,
  submitOwnerPayoutRequest,
  type AuthorizedFacilityBundle,
  type HostEarningsLedgerSummary,
} from '@/src/services';

interface PayoutAccountItem {
  id: string;
  accountType: 'bank_account' | 'upi_id';
  holderName: string;
  maskedNumber: string;
  bankName?: string;
  isDefault: boolean;
}

interface PayoutTransactionItem {
  id: string;
  referenceId: string;
  amount: number;
  destination: string;
  requestDate: string;
  completionDate?: string;
  status: 'Sample Settled' | 'Preview Requested';
}

const INITIAL_ACCOUNTS: readonly PayoutAccountItem[] = [
  {
    id: 'acc-1',
    accountType: 'bank_account',
    holderName: 'Sample Host Account',
    maskedNumber: 'HDFC Bank •••• 4589',
    bankName: 'HDFC Bank',
    isDefault: true,
  },
  {
    id: 'acc-2',
    accountType: 'upi_id',
    holderName: 'Sample Host Account',
    maskedNumber: 'samplehost@okaxis',
    isDefault: false,
  },
];

const INITIAL_PAYOUTS: readonly PayoutTransactionItem[] = [
  {
    id: 'pay-101',
    referenceId: 'PO-DEMO-8941',
    amount: 14200,
    destination: 'HDFC Bank •••• 4589',
    requestDate: '2026-12-10',
    completionDate: '2026-12-11',
    status: 'Sample Settled',
  },
  {
    id: 'pay-102',
    referenceId: 'PO-DEMO-7720',
    amount: 9850,
    destination: 'samplehost@okaxis',
    requestDate: '2026-12-01',
    completionDate: '2026-12-02',
    status: 'Sample Settled',
  },
];

export function OwnerEarningsPage() {
  const navigate = useNavigate();
  const { authUser, isLiveBackend } = useAuth();

  // Live Supabase ledger state
  const [liveBundles, setLiveBundles] = useState<
    readonly AuthorizedFacilityBundle[]
  >([]);
  const [liveLedger, setLiveLedger] =
    useState<HostEarningsLedgerSummary | null>(null);
  const [isLoadingLive, setIsLoadingLive] = useState(false);
  const [liveError, setLiveError] = useState<string | null>(null);
  const [selectedPayoutAccountId, setSelectedPayoutAccountId] = useState('');

  // Demo mode local state
  const [accounts, setAccounts] = useState<PayoutAccountItem[]>(() => [
    ...INITIAL_ACCOUNTS,
  ]);
  const [payouts, setPayouts] = useState<PayoutTransactionItem[]>(() => [
    ...INITIAL_PAYOUTS,
  ]);

  const [isAddAccountModalOpen, setIsAddAccountModalOpen] = useState(false);
  const [isWithdrawModalOpen, setIsWithdrawModalOpen] = useState(false);
  const [newAccHolder, setNewAccHolder] = useState('');
  const [newAccNum, setNewAccNum] = useState('');
  const [newBankName, setNewBankName] = useState('');
  const [withdrawAmount, setWithdrawAmount] = useState('0');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);
  const [feedbackMessage, setFeedbackMessage] = useState<string | null>(null);

  const loadLiveLedger = useCallback(async () => {
    if (!isLiveBackend || !authUser) {
      setLiveBundles([]);
      setLiveLedger(null);
      return;
    }

    setIsLoadingLive(true);
    setLiveError(null);

    const portfolioRes = await getAuthorizedFacilityPortfolio({
      userId: authUser.id,
      scope: 'individual_owner',
    });

    if (!portfolioRes.ok) {
      setIsLoadingLive(false);
      setLiveError(portfolioRes.error.message);
      return;
    }

    setLiveBundles(portfolioRes.data);
    const ledgerRes = await getHostEarningsLedger(
      portfolioRes.data.map((b) => b.listing.id),
      authUser.id
    );
    setIsLoadingLive(false);

    if (!ledgerRes.ok) {
      setLiveError(ledgerRes.error.message);
      return;
    }

    setLiveLedger(ledgerRes.data);
    setWithdrawAmount(String(ledgerRes.data.availableBalance));
    if (ledgerRes.data.payoutAccounts.length > 0) {
      const def =
        ledgerRes.data.payoutAccounts.find((a) => a.is_default) ??
        ledgerRes.data.payoutAccounts[0];
      setSelectedPayoutAccountId(def.id);
    }
  }, [authUser, isLiveBackend]);

  useEffect(() => {
    void loadLiveLedger();
  }, [loadLiveLedger]);

  const titleByListingId = useMemo(() => {
    const map = new Map<string, string>();
    for (const bundle of liveBundles) {
      map.set(bundle.listing.id, bundle.listing.title);
    }
    return map;
  }, [liveBundles]);

  // Sample fallback figures strictly for !isLiveBackend
  const demoNetOwnerEarnings = 35328;
  const demoAvailableBalance = 8450;
  const demoPendingSettlement = 2300;
  const demoCashCollected = 1800;
  const demoCashCommissionDue = 144;

  const netOwnerEarnings = isLiveBackend
    ? (liveLedger?.netOwnerEarnings ?? 0)
    : demoNetOwnerEarnings;
  const availableBalance = isLiveBackend
    ? (liveLedger?.availableBalance ?? 0)
    : demoAvailableBalance;
  const pendingSettlement = isLiveBackend
    ? (liveLedger?.pendingSettlementAmount ?? 0)
    : demoPendingSettlement;
  const cashCollectedAtFacility = isLiveBackend
    ? (liveLedger?.cashCollectedTotal ?? 0)
    : demoCashCollected;
  const cashCommissionDue = isLiveBackend
    ? (liveLedger?.cashCommissionDue ?? 0)
    : demoCashCommissionDue;
  const activeCurrency = isLiveBackend ? (liveLedger?.currency ?? 'INR') : 'INR';

  const handleAddAccount = async (e: FormEvent) => {
    e.preventDefault();
    if (!newAccHolder.trim() || !newAccNum.trim()) {
      setModalError('Enter both account holder name and a bank account or UPI ID.');
      return;
    }

    if (isLiveBackend && authUser) {
      setIsSubmitting(true);
      const res = await addOwnerPayoutAccount({
        accountType: newAccNum.includes('@') ? 'upi_id' : 'bank_account',
        accountHolderName: newAccHolder.trim(),
        accountNumberMasked: newAccNum.trim(),
        bankName: newBankName.trim() || null,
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
      setFeedbackMessage(
        'Payout destination saved to Supabase (pending admin verification).'
      );
      await loadLiveLedger();
      return;
    }

    const created: PayoutAccountItem = {
      id: `acc-${Date.now()}`,
      accountType: newAccNum.includes('@') ? 'upi_id' : 'bank_account',
      holderName: newAccHolder.trim(),
      maskedNumber: newAccNum.trim(),
      isDefault: accounts.length === 0,
    };

    setAccounts((prev) => [...prev, created]);
    setNewAccHolder('');
    setNewAccNum('');
    setModalError(null);
    setIsAddAccountModalOpen(false);
    setFeedbackMessage(
      'Preview payout destination added to local session state (not persisted to bank/database yet).'
    );
  };

  const handleRequestWithdrawal = async () => {
    const amt = Number(withdrawAmount);
    if (!Number.isFinite(amt) || amt <= 0) {
      setModalError('Enter a valid withdrawal amount greater than 0.');
      return;
    }
    if (amt > availableBalance) {
      setModalError(
        `Withdrawal cannot exceed available balance (${formatCurrency(availableBalance, activeCurrency)}).`
      );
      return;
    }

    if (isLiveBackend && authUser) {
      if (!selectedPayoutAccountId) {
        setModalError('Add or select a payout destination first.');
        return;
      }
      setIsSubmitting(true);
      const res = await submitOwnerPayoutRequest({
        payoutAccountId: selectedPayoutAccountId,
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
      setFeedbackMessage(
        `Payout request ${res.data.reference_id} for ${formatCurrency(amt, activeCurrency)} submitted.`
      );
      await loadLiveLedger();
      return;
    }

    const defaultAcc = accounts.find((a) => a.isDefault) ?? accounts[0];
    const newPayout: PayoutTransactionItem = {
      id: `pay-${Date.now()}`,
      referenceId: `PO-DEMO-${Math.floor(1000 + Math.random() * 9000)}`,
      amount: amt,
      destination: defaultAcc
        ? defaultAcc.maskedNumber
        : 'Default Bank Account',
      requestDate: new Date().toISOString().split('T')[0],
      status: 'Preview Requested',
    };

    setPayouts((prev) => [newPayout, ...prev]);
    setModalError(null);
    setIsWithdrawModalOpen(false);
    setFeedbackMessage(
      `Preview payout entry of ${formatCurrency(amt, 'INR')} recorded locally. Live bank payouts are not active yet.`
    );
  };

  return (
    <Container maxWidth="xl" className="space-y-8 py-6 sm:py-8">
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--spotza-border-subtle)] pb-6">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="success">Parking Owner / Host</Badge>
            {!isLiveBackend && (
              <Badge variant="warning" showIcon={false}>
                Sample Ledger Preview
              </Badge>
            )}
          </div>
          <h1 className="text-2xl font-extrabold tracking-tight text-[var(--spotza-deep-forest)] sm:text-3xl">
            My Earnings &amp; Payouts
          </h1>
          <p className="text-xs text-[var(--spotza-text-secondary)] sm:text-sm">
            {isLiveBackend
              ? 'Live gross revenue, authoritative commission deductions, payout destinations, and settlement ledger.'
              : 'Preview your gross revenue, provisional commission estimates, payout destinations, and cash collections.'}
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
            {isLiveBackend ? 'Request Withdrawal' : 'Preview Withdrawal'}
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => navigate(OWNER_ROUTES.DASHBOARD)}
          >
            Back to Dashboard
          </Button>
        </div>
      </header>

      {!isLiveBackend && (
        <Alert variant="info" title="Sample Financial Data (Frontend Preview)">
          Balances, payout accounts, and settlement rows shown below are sample
          placeholder figures for UI inspection until connected to Supabase.
        </Alert>
      )}

      {isLiveBackend && liveError && (
        <Alert variant="warning" title="Ledger Notice">
          {liveError}
        </Alert>
      )}

      {feedbackMessage && (
        <Alert variant="info" title="Payout Update">
          {feedbackMessage}
        </Alert>
      )}

      <section aria-label="Earnings overview" className="space-y-4">
        <h2 className="text-lg font-bold text-[var(--spotza-deep-forest)]">
          Earnings &amp; Settlement Overview
        </h2>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Card padding="md" className="border-[var(--spotza-emerald)]/30">
            <p className="text-xs font-bold text-[var(--spotza-text-secondary)]">
              Available Payout Balance
            </p>
            <p className="mt-1 text-2xl font-extrabold tabular-nums text-[var(--spotza-deep-forest)]">
              {isLoadingLive
                ? '...'
                : formatCurrency(availableBalance, activeCurrency)}
            </p>
            <p className="mt-0.5 text-[11px] text-[var(--spotza-secondary-green)]">
              {isLiveBackend ? 'Net earned minus requested payouts' : 'Sample settled preview'}
            </p>
          </Card>

          <Card padding="md" className="border-[var(--spotza-border-subtle)]">
            <p className="text-xs font-bold text-[var(--spotza-text-secondary)]">
              Net Owner Earnings
            </p>
            <p className="mt-1 text-2xl font-extrabold tabular-nums text-[var(--spotza-deep-forest)]">
              {isLoadingLive
                ? '...'
                : formatCurrency(netOwnerEarnings, activeCurrency)}
            </p>
            <p className="mt-0.5 text-[11px] text-[var(--spotza-text-secondary)]">
              {isLiveBackend
                ? `Commission deducted: ${formatCurrency(liveLedger?.ownerCommissionTotal ?? 0, activeCurrency)}`
                : 'Provisional configurable fee sample'}
            </p>
          </Card>

          <Card padding="md" className="border-[var(--spotza-border-subtle)]">
            <p className="text-xs font-bold text-[var(--spotza-text-secondary)]">
              Pending Settlements
            </p>
            <p className="mt-1 text-2xl font-extrabold tabular-nums text-[var(--spotza-deep-forest)]">
              {isLoadingLive
                ? '...'
                : formatCurrency(pendingSettlement, activeCurrency)}
            </p>
            <p className="mt-0.5 text-[11px] text-[var(--spotza-text-secondary)]">
              In-progress payment authorizations
            </p>
          </Card>

          <Card padding="md" className="border-[var(--spotza-border-subtle)]">
            <p className="text-xs font-bold text-[var(--spotza-text-secondary)]">
              Cash Collected at Facility
            </p>
            <p className="mt-1 text-2xl font-extrabold tabular-nums text-[var(--spotza-deep-forest)]">
              {isLoadingLive
                ? '...'
                : formatCurrency(cashCollectedAtFacility, activeCurrency)}
            </p>
            <p className="mt-0.5 text-[11px] text-[var(--spotza-secondary-green)]">
              Commission due: {formatCurrency(cashCommissionDue, activeCurrency)}
            </p>
          </Card>
        </div>
      </section>

      <section aria-label="Payout accounts" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-bold text-[var(--spotza-deep-forest)]">
            Payout Destinations
          </h2>
          <Button
            variant="outline"
            size="sm"
            leftIcon={<ArrowUpRight className="h-4 w-4" />}
            onClick={() => {
              setModalError(null);
              setIsAddAccountModalOpen(true);
            }}
          >
            Add Bank / UPI Account
          </Button>
        </div>

        {isLiveBackend ? (
          (liveLedger?.payoutAccounts.length ?? 0) === 0 ? (
            <EmptyState
              title="No payout destination saved yet"
              description="Add a bank account or UPI ID to submit payout withdrawal requests."
            />
          ) : (
            <div className="grid gap-4 sm:grid-cols-2">
              {liveLedger?.payoutAccounts.map((acc) => (
                <Card
                  key={acc.id}
                  padding="md"
                  className="border-[var(--spotza-border-subtle)]"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <Badge
                          variant={acc.is_default ? 'success' : 'default'}
                          showIcon={false}
                        >
                          {acc.is_default ? 'Default' : 'Secondary'}
                        </Badge>
                        <Badge
                          variant={acc.is_verified ? 'success' : 'warning'}
                          showIcon={false}
                        >
                          {acc.is_verified ? 'Verified' : 'Pending Verification'}
                        </Badge>
                        <Badge variant="info" showIcon={false}>
                          {acc.account_type === 'bank_account' ? 'Bank' : 'UPI'}
                        </Badge>
                      </div>
                      <p className="text-base font-bold text-[var(--spotza-deep-forest)]">
                        {acc.account_holder_name}
                      </p>
                      <p className="font-mono text-xs text-[var(--spotza-text-secondary)]">
                        {acc.account_number_masked}
                        {acc.bank_name ? ` · ${acc.bank_name}` : ''}
                      </p>
                    </div>
                    <ShieldCheck className="h-5 w-5 shrink-0 text-[var(--spotza-emerald)]" />
                  </div>
                </Card>
              ))}
            </div>
          )
        ) : (
          <div className="grid gap-4 sm:grid-cols-2">
            {accounts.map((acc) => (
              <Card
                key={acc.id}
                padding="md"
                className="border-[var(--spotza-border-subtle)]"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <Badge
                        variant={acc.isDefault ? 'success' : 'default'}
                        showIcon={false}
                      >
                        {acc.isDefault
                          ? 'Default Preview Account'
                          : 'Sample Account'}
                      </Badge>
                      <Badge variant="info" showIcon={false}>
                        {acc.accountType === 'bank_account' ? 'Bank' : 'UPI'}
                      </Badge>
                    </div>
                    <p className="text-base font-bold text-[var(--spotza-deep-forest)]">
                      {acc.holderName}
                    </p>
                    <p className="font-mono text-xs text-[var(--spotza-text-secondary)]">
                      {acc.maskedNumber}
                    </p>
                  </div>
                  <ShieldCheck className="h-5 w-5 shrink-0 text-[var(--spotza-emerald)]" />
                </div>
              </Card>
            ))}
          </div>
        )}
      </section>

      {isLiveBackend && (
        <section aria-label="Facility booking financial entries" className="space-y-4">
          <h2 className="text-lg font-bold text-[var(--spotza-deep-forest)]">
            Facility Booking Earnings Breakdown
          </h2>

          {(liveLedger?.entries.length ?? 0) === 0 ? (
            <EmptyState
              title="No facility booking ledger entries yet"
              description="Confirmed bookings on your facilities will populate per-booking gross, commission, and net payout figures here."
            />
          ) : (
            <Card padding="none">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs text-[var(--spotza-text-primary)]">
                  <thead className="border-b border-[var(--spotza-border-subtle)] bg-[var(--spotza-warm-white)] font-bold text-[var(--spotza-deep-forest)]">
                    <tr>
                      <th className="px-6 py-3.5">Booking Ref</th>
                      <th className="px-6 py-3.5">Facility</th>
                      <th className="px-6 py-3.5">Gross</th>
                      <th className="px-6 py-3.5">Commission</th>
                      <th className="px-6 py-3.5">Net Payout</th>
                      <th className="px-6 py-3.5">Payment Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--spotza-border-subtle)]">
                    {liveLedger?.entries.map((entry) => (
                      <tr
                        key={entry.bookingId}
                        className="hover:bg-[var(--spotza-warm-white)]/50"
                      >
                        <td className="px-6 py-4 font-mono font-bold text-[var(--spotza-deep-forest)]">
                          {entry.bookingReference}
                        </td>
                        <td className="px-6 py-4 text-[var(--spotza-text-secondary)]">
                          {titleByListingId.get(entry.listingId) ?? 'Facility'}
                        </td>
                        <td className="px-6 py-4 tabular-nums">
                          {formatCurrency(entry.grossTotal, entry.currency)}
                        </td>
                        <td className="px-6 py-4 tabular-nums text-[var(--spotza-text-secondary)]">
                          {formatCurrency(
                            entry.commissionDeduction,
                            entry.currency
                          )}
                        </td>
                        <td className="px-6 py-4 font-extrabold tabular-nums text-[var(--spotza-deep-forest)]">
                          {formatCurrency(entry.netOwnerPayout, entry.currency)}
                        </td>
                        <td className="px-6 py-4">
                          <Badge
                            variant={
                              entry.paymentStatus === 'succeeded' ||
                              entry.paymentStatus === 'captured'
                                ? 'success'
                                : 'warning'
                            }
                            showIcon={false}
                          >
                            {entry.paymentStatus}
                          </Badge>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          )}
        </section>
      )}

      <section aria-label="Payout history" className="space-y-4">
        <h2 className="text-lg font-bold text-[var(--spotza-deep-forest)]">
          Payout Transaction Ledger
        </h2>

        {isLiveBackend ? (
          (liveLedger?.payoutRequests.length ?? 0) === 0 ? (
            <EmptyState
              title="No payout requests submitted yet"
              description="Submitted withdrawal requests and their settlement status will appear here."
            />
          ) : (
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
                      <tr
                        key={pr.id}
                        className="hover:bg-[var(--spotza-warm-white)]/50"
                      >
                        <td className="px-6 py-4 font-mono font-bold text-[var(--spotza-deep-forest)]">
                          {pr.reference_id}
                        </td>
                        <td className="px-6 py-4 text-[var(--spotza-text-secondary)]">
                          {new Date(pr.created_at).toLocaleDateString()}
                        </td>
                        <td className="px-6 py-4 font-extrabold tabular-nums text-[var(--spotza-deep-forest)]">
                          {formatCurrency(Number(pr.amount), pr.currency)}
                        </td>
                        <td className="px-6 py-4">
                          <Badge
                            variant={
                              pr.payout_status === 'successful'
                                ? 'success'
                                : pr.payout_status === 'failed' ||
                                    pr.payout_status === 'reversed'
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
          )
        ) : (
          <Card padding="none">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs text-[var(--spotza-text-primary)]">
                <thead className="border-b border-[var(--spotza-border-subtle)] bg-[var(--spotza-warm-white)] font-bold text-[var(--spotza-deep-forest)]">
                  <tr>
                    <th className="px-6 py-3.5">Reference ID</th>
                    <th className="px-6 py-3.5">Destination</th>
                    <th className="px-6 py-3.5">Request Date</th>
                    <th className="px-6 py-3.5">Amount</th>
                    <th className="px-6 py-3.5">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--spotza-border-subtle)]">
                  {payouts.map((p) => (
                    <tr
                      key={p.id}
                      className="hover:bg-[var(--spotza-warm-white)]/50"
                    >
                      <td className="px-6 py-4 font-mono font-bold text-[var(--spotza-deep-forest)]">
                        {p.referenceId}
                      </td>
                      <td className="px-6 py-4 text-[var(--spotza-text-secondary)]">
                        {p.destination}
                      </td>
                      <td className="px-6 py-4 text-[var(--spotza-text-secondary)]">
                        {p.requestDate}
                      </td>
                      <td className="px-6 py-4 font-extrabold tabular-nums text-[var(--spotza-deep-forest)]">
                        {formatCurrency(p.amount, 'INR')}
                      </td>
                      <td className="px-6 py-4">
                        <Badge
                          variant={
                            p.status === 'Sample Settled' ? 'success' : 'warning'
                          }
                          showIcon={false}
                        >
                          {p.status}
                        </Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        )}
      </section>

      <Modal
        isOpen={isAddAccountModalOpen}
        onClose={() => setIsAddAccountModalOpen(false)}
        title="Add Payout Account"
        description={
          isLiveBackend
            ? 'New destinations start as pending verification.'
            : 'Add a sample bank account or UPI VPA in local preview state.'
        }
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
              form="add-payout-account-form"
              variant="primary"
              size="sm"
              isLoading={isSubmitting}
            >
              Save Payout Account
            </Button>
          </>
        }
      >
        <form
          id="add-payout-account-form"
          onSubmit={(e) => void handleAddAccount(e)}
          className="space-y-4"
        >
          {modalError && (
            <Alert variant="error" title="Validation Error">
              {modalError}
            </Alert>
          )}
          <div className="space-y-1.5">
            <label
              htmlFor="owner-payout-holder"
              className="block text-xs font-bold text-[var(--spotza-deep-forest)]"
            >
              Account Holder Full Name
            </label>
            <input
              id="owner-payout-holder"
              type="text"
              placeholder="e.g. Priya Nair"
              value={newAccHolder}
              onChange={(e) => setNewAccHolder(e.target.value)}
              className="w-full rounded-xl border border-[var(--spotza-border-subtle)] bg-[var(--spotza-white)] px-3 py-2 text-xs font-medium text-[var(--spotza-text-primary)] focus:border-[var(--spotza-emerald)] focus:outline-none"
            />
          </div>
          <div className="space-y-1.5">
            <label
              htmlFor="owner-payout-number"
              className="block text-xs font-bold text-[var(--spotza-deep-forest)]"
            >
              Masked Bank Account Number or UPI ID
            </label>
            <input
              id="owner-payout-number"
              type="text"
              placeholder="e.g. •••• 1234 or user@okhdfcbank"
              value={newAccNum}
              onChange={(e) => setNewAccNum(e.target.value)}
              className="w-full rounded-xl border border-[var(--spotza-border-subtle)] bg-[var(--spotza-white)] px-3 py-2 text-xs font-medium text-[var(--spotza-text-primary)] focus:border-[var(--spotza-emerald)] focus:outline-none"
            />
          </div>
          {isLiveBackend && (
            <div className="space-y-1.5">
              <label
                htmlFor="owner-payout-bank"
                className="block text-xs font-bold text-[var(--spotza-deep-forest)]"
              >
                Bank Name (optional for UPI)
              </label>
              <input
                id="owner-payout-bank"
                type="text"
                placeholder="e.g. HDFC Bank"
                value={newBankName}
                onChange={(e) => setNewBankName(e.target.value)}
                className="w-full rounded-xl border border-[var(--spotza-border-subtle)] bg-[var(--spotza-white)] px-3 py-2 text-xs font-medium text-[var(--spotza-text-primary)] focus:border-[var(--spotza-emerald)] focus:outline-none"
              />
            </div>
          )}
        </form>
      </Modal>

      <Modal
        isOpen={isWithdrawModalOpen}
        onClose={() => setIsWithdrawModalOpen(false)}
        title={isLiveBackend ? 'Request Withdrawal' : 'Preview Earnings Withdrawal'}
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
              onClick={() => void handleRequestWithdrawal()}
            >
              {isLiveBackend ? 'Submit Payout Request' : 'Record Withdrawal Preview'}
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
              label="Payout Destination"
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
              htmlFor="owner-withdraw-amount"
              className="block text-xs font-bold text-[var(--spotza-deep-forest)]"
            >
              Withdrawal Amount ({activeCurrency})
            </label>
            <input
              id="owner-withdraw-amount"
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
              Simulates recording a settlement request to (
              {accounts[0]?.maskedNumber}) in local state only.
            </p>
          )}
        </div>
      </Modal>
    </Container>
  );
}
