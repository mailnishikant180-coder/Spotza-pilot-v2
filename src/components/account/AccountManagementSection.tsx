import { useEffect, useState, type FormEvent } from 'react';
import {
  CheckCircle2,
  KeyRound,
  Lock,
  Mail,
  Phone,
  Save,
  ShieldCheck,
} from 'lucide-react';
import { useAuth } from '@/src/app/AuthContext';
import {
  Alert,
  Badge,
  Button,
  Card,
  Divider,
  Input,
} from '@/src/components';
import { updateAuthenticatedPassword } from '@/src/services';

export function AccountManagementSection() {
  const {
    account,
    customerProfile,
    enabledRoles,
    featureFlags,
    isLiveBackend,
    updateFullName,
    refreshAccountData,
  } = useAuth();

  const [fullName, setFullName] = useState(customerProfile?.fullName ?? '');
  const [isSavingProfile, setIsSavingProfile] = useState(false);
  const [profileFeedback, setProfileFeedback] = useState<{
    variant: 'success' | 'error' | 'info';
    message: string;
  } | null>(null);

  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [isUpdatingPassword, setIsUpdatingPassword] = useState(false);
  const [passwordFeedback, setPasswordFeedback] = useState<{
    variant: 'success' | 'error';
    message: string;
  } | null>(null);

  useEffect(() => {
    setFullName(customerProfile?.fullName ?? '');
  }, [customerProfile?.fullName]);

  const handleSaveProfile = async (event: FormEvent) => {
    event.preventDefault();
    setProfileFeedback(null);

    if (fullName.trim().length < 2) {
      setProfileFeedback({
        variant: 'error',
        message: 'Full name must be at least 2 characters.',
      });
      return;
    }

    if (!isLiveBackend) {
      setProfileFeedback({
        variant: 'info',
        message:
          'Demo Mode active: connect Supabase credentials to persist profile edits to PostgreSQL.',
      });
      return;
    }

    setIsSavingProfile(true);
    const res = await updateFullName(fullName);
    setIsSavingProfile(false);

    if (!res.ok) {
      setProfileFeedback({
        variant: 'error',
        message: res.error.message,
      });
      return;
    }

    setProfileFeedback({
      variant: 'success',
      message: 'Profile details updated in PostgreSQL.',
    });
    await refreshAccountData();
  };

  const handleChangePassword = async (event: FormEvent) => {
    event.preventDefault();
    setPasswordFeedback(null);

    if (!isLiveBackend) {
      setPasswordFeedback({
        variant: 'error',
        message:
          'Password updates require an active Supabase Auth session.',
      });
      return;
    }

    if (newPassword.length < 8) {
      setPasswordFeedback({
        variant: 'error',
        message: 'New password must be at least 8 characters long.',
      });
      return;
    }

    if (newPassword !== confirmPassword) {
      setPasswordFeedback({
        variant: 'error',
        message: 'Passwords do not match.',
      });
      return;
    }

    setIsUpdatingPassword(true);
    const res = await updateAuthenticatedPassword(newPassword);
    setIsUpdatingPassword(false);

    if (!res.ok) {
      setPasswordFeedback({
        variant: 'error',
        message: res.error.message,
      });
      return;
    }

    setNewPassword('');
    setConfirmPassword('');
    setPasswordFeedback({
      variant: 'success',
      message: 'Your password has been updated via Supabase Auth.',
    });
  };

  const disabledUpcomingFeatures = featureFlags.filter((f) => !f.is_enabled);

  return (
    <div className="space-y-6">
      <Card
        padding="lg"
        header={
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-2 text-base font-bold text-[var(--spotza-deep-forest)]">
              <ShieldCheck className="h-4 w-4 text-[var(--spotza-emerald)]" />
              Account Verification &amp; Profile Details
            </span>
            <Badge
              variant={
                account?.accountStatusLabel === 'active'
                  ? 'success'
                  : 'warning'
              }
              showIcon={false}
            >
              {isLiveBackend
                ? account?.accountStatusLabel ?? 'pending_verification'
                : 'Demo Preview'}
            </Badge>
          </div>
        }
      >
        <div className="space-y-5">
          {profileFeedback && (
            <Alert variant={profileFeedback.variant} title="Profile Update">
              {profileFeedback.message}
            </Alert>
          )}

          <form onSubmit={handleSaveProfile} className="space-y-4">
            <Input
              label="Full Name"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="Enter your full name"
              required
            />

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="rounded-xl border border-[var(--spotza-border-subtle)] bg-[var(--spotza-warm-white)] p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[var(--spotza-text-secondary)]">
                    <Mail className="h-3.5 w-3.5 text-[var(--spotza-emerald)]" />
                    Email
                  </span>
                  <Badge
                    variant={account?.emailVerified ? 'success' : 'default'}
                    showIcon={false}
                  >
                    {account?.emailVerified ? 'Verified' : 'Unverified'}
                  </Badge>
                </div>
                <p className="mt-1.5 truncate text-sm font-semibold text-[var(--spotza-deep-forest)]">
                  {account?.emailPlaceholder ?? 'Not provided'}
                </p>
              </div>

              <div className="rounded-xl border border-[var(--spotza-border-subtle)] bg-[var(--spotza-warm-white)] p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[var(--spotza-text-secondary)]">
                    <Phone className="h-3.5 w-3.5 text-[var(--spotza-emerald)]" />
                    Phone Number
                  </span>
                  <Badge
                    variant={account?.phoneVerified ? 'success' : 'default'}
                    showIcon={false}
                  >
                    {account?.phoneVerified ? 'Verified' : 'Unverified'}
                  </Badge>
                </div>
                <p className="mt-1.5 truncate text-sm font-semibold tabular-nums text-[var(--spotza-deep-forest)]">
                  {account?.mobilePlaceholder ?? 'Not provided'}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-1.5 text-xs text-[var(--spotza-text-secondary)]">
                <span className="font-semibold text-[var(--spotza-deep-forest)]">
                  Permitted roles:
                </span>
                {enabledRoles.map((role) => (
                  <Badge key={role} variant="info" showIcon={false}>
                    {role}
                  </Badge>
                ))}
              </div>
              <Button
                type="submit"
                variant="primary"
                size="sm"
                isLoading={isSavingProfile}
                leftIcon={<Save className="h-4 w-4" />}
              >
                Save Full Name
              </Button>
            </div>
          </form>

          <Divider spacing="sm" />

          <form onSubmit={handleChangePassword} className="space-y-4">
            <div className="flex items-center gap-2">
              <KeyRound className="h-4 w-4 text-[var(--spotza-emerald)]" />
              <h3 className="text-sm font-bold text-[var(--spotza-deep-forest)]">
                Change Password
              </h3>
            </div>

            {passwordFeedback && (
              <Alert variant={passwordFeedback.variant} title="Password Update">
                {passwordFeedback.message}
              </Alert>
            )}

            <div className="grid gap-3 sm:grid-cols-2">
              <Input
                label="New Password"
                type="password"
                autoComplete="new-password"
                placeholder="Minimum 8 characters"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
              />
              <Input
                label="Confirm New Password"
                type="password"
                autoComplete="new-password"
                placeholder="Re-enter new password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
              />
            </div>

            <div className="flex items-center justify-between gap-3">
              <span className="inline-flex items-center gap-1.5 text-xs text-[var(--spotza-text-secondary)]">
                <CheckCircle2 className="h-3.5 w-3.5 text-[var(--spotza-emerald)]" />
                Passwords are stored exclusively by Supabase Auth.
              </span>
              <Button
                type="submit"
                variant="outline"
                size="sm"
                isLoading={isUpdatingPassword}
                disabled={!isLiveBackend}
              >
                Update Password
              </Button>
            </div>
          </form>

          {disabledUpcomingFeatures.length > 0 && (
            <>
              <Divider spacing="sm" />
              <div className="space-y-2">
                <p className="inline-flex items-center gap-1.5 text-xs font-bold text-[var(--spotza-deep-forest)]">
                  <Lock className="h-3.5 w-3.5 text-[var(--spotza-emerald)]" />
                  Admin-Gated Future Features
                </p>
                <div className="grid gap-2 sm:grid-cols-2">
                  {disabledUpcomingFeatures.map((flag) => (
                    <div
                      key={flag.feature_key}
                      className="flex items-center justify-between rounded-lg border border-[var(--spotza-border-subtle)] bg-[var(--spotza-warm-white)] px-3 py-2 text-xs"
                    >
                      <span className="font-semibold text-[var(--spotza-deep-forest)]">
                        {flag.feature_name}
                      </span>
                      <Badge variant="default" showIcon={false}>
                        Coming Soon
                      </Badge>
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}
        </div>
      </Card>
    </div>
  );
}
