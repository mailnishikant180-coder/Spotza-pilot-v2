import { useEffect, useRef, useState, type ClipboardEvent, type KeyboardEvent } from 'react';
import { ArrowLeft, Clock, RefreshCw, ShieldCheck } from 'lucide-react';
import { Alert, Badge, Button, Card } from '@/src/components';
import { cn } from '@/src/utils/cn';

export interface OtpVerificationCardProps {
  destination: string;
  channel: 'email' | 'sms' | 'whatsapp';
  cooldownSeconds: number;
  isVerifying: boolean;
  errorMessage: string | null;
  onVerify: (otp: string) => Promise<void> | void;
  onResend: () => Promise<void> | void;
  onChangeDestination: () => void;
  className?: string;
}

export function OtpVerificationCard({
  destination,
  channel,
  cooldownSeconds,
  isVerifying,
  errorMessage,
  onVerify,
  onResend,
  onChangeDestination,
  className,
}: OtpVerificationCardProps) {
  const [digits, setDigits] = useState<string[]>(['', '', '', '']);
  const inputRefs = useRef<(HTMLInputElement | null)[]>([]);

  useEffect(() => {
    // Auto-focus first input box on mount
    inputRefs.current[0]?.focus();
  }, []);

  const channelLabel =
    channel === 'email'
      ? 'Email'
      : channel === 'whatsapp'
        ? 'WhatsApp'
        : 'SMS';

  const otpValue = digits.join('');
  const isComplete = otpValue.length === 4 && /^\d{4}$/.test(otpValue);

  const handleDigitChange = (index: number, val: string) => {
    const numeric = val.replace(/\D/g, '');
    if (!numeric) {
      const next = [...digits];
      next[index] = '';
      setDigits(next);
      return;
    }

    const char = numeric.slice(-1);
    const next = [...digits];
    next[index] = char;
    setDigits(next);

    // Auto-advance to next box
    if (index < 3 && char) {
      inputRefs.current[index + 1]?.focus();
    }
  };

  const handleKeyDown = (index: number, e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace') {
      if (!digits[index] && index > 0) {
        inputRefs.current[index - 1]?.focus();
      }
    } else if (e.key === 'ArrowLeft' && index > 0) {
      inputRefs.current[index - 1]?.focus();
    } else if (e.key === 'ArrowRight' && index < 3) {
      inputRefs.current[index + 1]?.focus();
    }
  };

  const handlePaste = (e: ClipboardEvent<HTMLInputElement>) => {
    e.preventDefault();
    const pasted = e.clipboardData.getData('text').replace(/\D/g, '').slice(0, 4);
    if (!pasted) return;

    const next = [...digits];
    for (let i = 0; i < 4; i += 1) {
      next[i] = pasted[i] || '';
    }
    setDigits(next);

    const focusIndex = Math.min(3, pasted.length);
    inputRefs.current[focusIndex]?.focus();
  };

  const handleSubmit = (e?: React.FormEvent) => {
    e?.preventDefault();
    if (isComplete && !isVerifying) {
      void onVerify(otpValue);
    }
  };

  return (
    <Card padding="lg" className={cn('space-y-5', className)}>
      <div className="space-y-1.5 text-center">
        <div className="flex items-center justify-center gap-2">
          <Badge variant="success" showIcon={false}>
            {channelLabel} Verification
          </Badge>
          <span className="text-xs text-[var(--spotza-text-secondary)]">
            4-digit security code
          </span>
        </div>
        <h2 className="text-lg font-bold text-[var(--spotza-deep-forest)] sm:text-xl">
          Enter 4-Digit Verification Code
        </h2>
        <p className="text-xs text-[var(--spotza-text-secondary)] sm:text-sm">
          We sent a 4-digit login OTP to{' '}
          <strong className="text-[var(--spotza-deep-forest)] break-all">{destination}</strong>
        </p>
      </div>

      {errorMessage && (
        <Alert variant="error" title="Verification Failed">
          {errorMessage}
        </Alert>
      )}

      <form onSubmit={handleSubmit} className="space-y-5">
        {/* Accessible 4-Digit Segmented OTP Input */}
        <div className="flex items-center justify-center gap-3 sm:gap-4">
          {digits.map((digit, idx) => (
            <input
              key={idx}
              ref={(el) => {
                inputRefs.current[idx] = el;
              }}
              type="text"
              inputMode="numeric"
              pattern="[0-9]*"
              autoComplete="one-time-code"
              maxLength={1}
              value={digit}
              onChange={(e) => handleDigitChange(idx, e.target.value)}
              onKeyDown={(e) => handleKeyDown(idx, e)}
              onPaste={handlePaste}
              aria-label={`Digit ${idx + 1} of 4-digit verification code`}
              className={cn(
                'h-14 w-12 sm:h-16 sm:w-14 text-center text-2xl font-extrabold tabular-nums rounded-2xl border bg-[var(--spotza-white)] shadow-xs transition-all',
                'focus:outline-none focus:ring-2 focus:ring-[var(--spotza-emerald)] focus:border-[var(--spotza-emerald)]',
                digit
                  ? 'border-[var(--spotza-emerald)] bg-[var(--spotza-mint)]/20 text-[var(--spotza-deep-forest)]'
                  : 'border-[var(--spotza-border-subtle)] text-[var(--spotza-text-primary)]'
              )}
            />
          ))}
        </div>

        <Button
          type="submit"
          variant="primary"
          size="lg"
          fullWidth
          disabled={!isComplete || isVerifying}
          isLoading={isVerifying}
          loadingText="Verifying Code..."
        >
          Verify 4-Digit OTP &amp; Continue
        </Button>

        {/* Resend Cooldown & Change Destination Options */}
        <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-2 text-xs border-t border-[var(--spotza-border-subtle)]">
          <button
            type="button"
            onClick={onChangeDestination}
            className="inline-flex items-center gap-1.5 font-semibold text-[var(--spotza-secondary-green)] hover:text-[var(--spotza-deep-forest)] transition-colors"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Change {channelLabel === 'Email' ? 'Email' : 'Number'}
          </button>

          <div className="flex items-center gap-2">
            {cooldownSeconds > 0 ? (
              <span className="inline-flex items-center gap-1 text-[var(--spotza-text-secondary)] font-medium">
                <Clock className="h-3.5 w-3.5 text-amber-600" />
                Resend in {cooldownSeconds}s
              </span>
            ) : (
              <button
                type="button"
                onClick={() => void onResend()}
                disabled={isVerifying}
                className="inline-flex items-center gap-1.5 font-semibold text-[var(--spotza-emerald)] hover:underline"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Resend OTP
              </button>
            )}
          </div>
        </div>

        <div className="rounded-xl bg-[var(--spotza-warm-white)] p-3 text-[11px] text-[var(--spotza-text-secondary)] flex items-start gap-2">
          <ShieldCheck className="h-4 w-4 shrink-0 text-[var(--spotza-emerald)] mt-0.5" />
          <span>
            Account login OTPs are single-use and valid for 10 minutes. For security,
            never share your login code with anyone.
          </span>
        </div>
      </form>
    </Card>
  );
}
