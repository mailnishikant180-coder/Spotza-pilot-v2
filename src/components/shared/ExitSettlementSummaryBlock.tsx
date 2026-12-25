import { CheckCircle2, Clock } from 'lucide-react';
import { Badge } from '@/src/components';
import { formatCurrency as formatCurrencyStrict } from '@/src/pages/driver/utils/parkingFilters';
import type { BookingRecord } from '@/src/services';

export interface ExitSettlementSummaryBlockProps {
  booking: BookingRecord;
  compact?: boolean;
}

const STATE_LABELS: Record<string, string> = {
  not_started: 'Not Started',
  EXIT_OTP_VERIFIED: 'EXIT_OTP_VERIFIED',
  EXIT_CHARGE_CALCULATED: 'EXIT_CHARGE_CALCULATED',
  PAYMENT_PENDING: 'PAYMENT_PENDING',
  PAYMENT_SUCCESSFUL: 'PAYMENT_SUCCESSFUL',
  CASH_SETTLED: 'CASH_SETTLED',
  EXIT_COMPLETED: 'EXIT_COMPLETED',
};

function getSettlementBadgeVariant(status?: string) {
  switch (status) {
    case 'EXIT_COMPLETED':
    case 'CASH_SETTLED':
    case 'PAYMENT_SUCCESSFUL':
      return 'success' as const;
    case 'PAYMENT_PENDING':
    case 'EXIT_CHARGE_CALCULATED':
      return 'warning' as const;
    case 'EXIT_OTP_VERIFIED':
      return 'info' as const;
    default:
      return 'default' as const;
  }
}

export function computeDisplayExitAmounts(booking: BookingRecord) {
  const extraTimeCharge = Math.max(0, Number(booking.extraTimeCharge ?? 0));
  const totalBase = Math.max(0, Number(booking.totalAmount ?? 0));
  const finalParkingAmount =
    Number(booking.finalParkingAmount ?? 0) > 0
      ? Number(booking.finalParkingAmount)
      : Math.round((totalBase + extraTimeCharge) * 100) / 100;

  const isPaidStatus =
    booking.paymentStatus === 'succeeded' ||
    booking.paymentStatus === 'captured' ||
    booking.paymentStatus === 'cash_collected';

  const amountAlreadyPaid =
    Number(booking.amountAlreadyPaid ?? 0) > 0
      ? Number(booking.amountAlreadyPaid)
      : isPaidStatus
        ? totalBase
        : 0;

  const amountDue =
    booking.exitVerifiedAt && booking.amountDue !== undefined
      ? Math.max(0, Number(booking.amountDue))
      : Math.max(0, Math.round((finalParkingAmount - amountAlreadyPaid) * 100) / 100);

  const billingMode: 'prepaid' | 'postpaid' =
    booking.billingMode === 'prepaid'
      ? 'prepaid'
      : (booking.paymentStatus === 'succeeded' || booking.paymentStatus === 'captured') &&
          booking.paymentMethod !== 'cash'
        ? 'prepaid'
        : 'postpaid';

  return {
    extraTimeCharge,
    finalParkingAmount,
    amountAlreadyPaid,
    amountDue,
    billingMode,
  };
}

export function ExitSettlementSummaryBlock({
  booking,
  compact = false,
}: ExitSettlementSummaryBlockProps) {
  const fmt = (amount: number) =>
    formatCurrencyStrict(amount, booking.currency === 'USD' ? 'USD' : 'INR');
  const amounts = computeDisplayExitAmounts(booking);
  const exitState = booking.exitSettlementStatus ?? 'not_started';
  const settled =
    exitState === 'EXIT_COMPLETED' ||
    exitState === 'CASH_SETTLED' ||
    exitState === 'PAYMENT_SUCCESSFUL' ||
    (Boolean(booking.exitVerifiedAt) && amounts.amountDue === 0);

  return (
    <div
      className={
        compact
          ? 'space-y-1.5 rounded-xl border border-[var(--spotza-border-subtle)] bg-[var(--spotza-warm-white)] p-2.5 text-xs'
          : 'space-y-2 rounded-xl border border-[var(--spotza-border-subtle)] bg-[var(--spotza-warm-white)] p-3.5 text-xs'
      }
      data-testid="exit-settlement-summary"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-mono font-bold text-[var(--spotza-deep-forest)]">
          {booking.bookingReference} · {amounts.billingMode.toUpperCase()}
        </span>
        <Badge variant={getSettlementBadgeVariant(exitState)} showIcon={false}>
          {STATE_LABELS[exitState] ?? exitState}
        </Badge>
      </div>

      <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-[var(--spotza-text-secondary)]">
        <div className="flex justify-between gap-2">
          <span>Final Amount</span>
          <strong className="tabular-nums text-[var(--spotza-deep-forest)]">
            {fmt(amounts.finalParkingAmount)}
          </strong>
        </div>
        <div className="flex justify-between gap-2">
          <span>Already Paid</span>
          <strong className="tabular-nums text-[var(--spotza-deep-forest)]">
            {fmt(amounts.amountAlreadyPaid)}
          </strong>
        </div>
        <div className="flex justify-between gap-2">
          <span>Extra / Overtime</span>
          <strong
            className={
              amounts.extraTimeCharge > 0
                ? 'tabular-nums text-amber-700'
                : 'tabular-nums text-[var(--spotza-deep-forest)]'
            }
          >
            {fmt(amounts.extraTimeCharge)}
          </strong>
        </div>
        <div className="flex justify-between gap-2">
          <span>Amount Due</span>
          <strong
            className={
              amounts.amountDue > 0
                ? 'tabular-nums text-red-700'
                : 'tabular-nums text-[var(--spotza-emerald)]'
            }
          >
            {fmt(amounts.amountDue)}
          </strong>
        </div>
        <div className="flex justify-between gap-2">
          <span>Method</span>
          <strong className="uppercase text-[var(--spotza-deep-forest)]">
            {booking.exitSettlementMethod || booking.paymentMethod || 'cash'}
          </strong>
        </div>
        <div className="flex justify-between gap-2">
          <span>Payment Status</span>
          <strong className="text-[var(--spotza-deep-forest)]">
            {booking.paymentStatus}
          </strong>
        </div>
      </div>

      {settled ? (
        <p className="flex items-center gap-1.5 font-semibold text-[var(--spotza-emerald)]">
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
          <span>
            Settled
            {booking.exitSettlementReference
              ? ` · Ref ${booking.exitSettlementReference}`
              : ''}
            {booking.exitSettledAt
              ? ` · ${new Date(booking.exitSettledAt).toLocaleString()}`
              : ''}
          </span>
        </p>
      ) : (
        amounts.amountDue > 0 &&
        booking.exitVerifiedAt && (
          <p className="flex items-center gap-1.5 font-semibold text-amber-700">
            <Clock className="h-3.5 w-3.5 shrink-0" />
            <span>
              Settlement pending ({fmt(amounts.amountDue)}) before final exit completion.
            </span>
          </p>
        )
      )}
    </div>
  );
}
