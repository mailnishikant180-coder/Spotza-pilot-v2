import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Bell, Mail, MessageSquare, Smartphone } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '@/src/app/AuthContext';
import {
  Alert,
  Badge,
  Button,
  Card,
  Container,
  Divider,
} from '@/src/components';
import { NOTIFICATION_ROUTES } from '@/src/constants/routes';

export function NotificationSettingsPage() {
  const navigate = useNavigate();
  useAuth();

  const [emailEnabled, setEmailEnabled] = useState(true);
  const [smsEnabled, setSmsEnabled] = useState(true);
  const [pushEnabled, setPushEnabled] = useState(true);
  const [whatsappEnabled, setWhatsappEnabled] = useState(false);
  const [bookingAlerts, setBookingAlerts] = useState(true);
  const [paymentAlerts, setPaymentAlerts] = useState(true);
  const [securityAlerts] = useState(true); // Mandatory security
  const [promotionalAlerts, setPromotionalAlerts] = useState(false);
  const [savedSuccess, setSavedSuccess] = useState(false);
  const saveTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
      }
    };
  }, []);

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    setSavedSuccess(true);
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
    }
    saveTimerRef.current = window.setTimeout(() => {
      setSavedSuccess(false);
      saveTimerRef.current = null;
    }, 3000);
  };

  return (
    <Container maxWidth="md" className="space-y-6 py-6 sm:py-8">
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--spotza-border-subtle)] pb-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="success">Communication Preferences</Badge>
            <Badge variant="warning" showIcon={false}>
              Local Session Preview
            </Badge>
          </div>
          <h1 className="text-2xl font-extrabold tracking-tight text-[var(--spotza-deep-forest)] sm:text-3xl">
            Notification Settings
          </h1>
          <p className="text-xs text-[var(--spotza-text-secondary)] sm:text-sm">
            Control how and when SPOTZA communicates booking updates and payment receipts.
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          leftIcon={<ArrowLeft className="h-4 w-4" />}
          onClick={() => navigate(NOTIFICATION_ROUTES.INBOX)}
        >
          Back to Inbox
        </Button>
      </header>

      <Alert variant="info" title="Preview Controls">
        Preference toggles below are interactive in your current browser session
        and will persist to your account profile once notification-preference
        database columns are connected.
      </Alert>

      {savedSuccess && (
        <Alert variant="success" title="Preview Preferences Updated">
          Your notification preference selection was applied for this browser
          session.
        </Alert>
      )}

      <form onSubmit={handleSave} className="space-y-6">
        {/* Channels */}
        <Card
          header={
            <h2 className="text-base font-bold text-[var(--spotza-deep-forest)]">
              Notification Channels
            </h2>
          }
        >
          <div className="space-y-4 text-sm">
            <label className="flex items-center justify-between gap-3 cursor-pointer">
              <div className="flex items-center gap-3">
                <Mail className="h-5 w-5 text-[var(--spotza-emerald)]" />
                <div>
                  <p className="font-bold text-[var(--spotza-deep-forest)]">Email Notifications</p>
                  <p className="text-xs text-[var(--spotza-text-secondary)]">Receive PDF receipts and booking confirmations via email</p>
                </div>
              </div>
              <input
                type="checkbox"
                checked={emailEnabled}
                onChange={(e) => setEmailEnabled(e.target.checked)}
                className="h-4 w-4 rounded border-[var(--spotza-border-subtle)] text-[var(--spotza-emerald)] focus:ring-[var(--spotza-emerald)]"
              />
            </label>

            <Divider spacing="none" />

            <label className="flex items-center justify-between gap-3 cursor-pointer">
              <div className="flex items-center gap-3">
                <Smartphone className="h-5 w-5 text-[var(--spotza-emerald)]" />
                <div>
                  <p className="font-bold text-[var(--spotza-deep-forest)]">SMS Notifications</p>
                  <p className="text-xs text-[var(--spotza-text-secondary)]">Instant SMS alerts for booking arrivals and PIN entry</p>
                </div>
              </div>
              <input
                type="checkbox"
                checked={smsEnabled}
                onChange={(e) => setSmsEnabled(e.target.checked)}
                className="h-4 w-4 rounded border-[var(--spotza-border-subtle)] text-[var(--spotza-emerald)] focus:ring-[var(--spotza-emerald)]"
              />
            </label>

            <Divider spacing="none" />

            <label className="flex items-center justify-between gap-3 cursor-pointer">
              <div className="flex items-center gap-3">
                <Bell className="h-5 w-5 text-[var(--spotza-emerald)]" />
                <div>
                  <p className="font-bold text-[var(--spotza-deep-forest)]">Push Notifications</p>
                  <p className="text-xs text-[var(--spotza-text-secondary)]">Browser and mobile push alerts for parking updates</p>
                </div>
              </div>
              <input
                type="checkbox"
                checked={pushEnabled}
                onChange={(e) => setPushEnabled(e.target.checked)}
                className="h-4 w-4 rounded border-[var(--spotza-border-subtle)] text-[var(--spotza-emerald)] focus:ring-[var(--spotza-emerald)]"
              />
            </label>

            <Divider spacing="none" />

            <label className="flex items-center justify-between gap-3 cursor-pointer">
              <div className="flex items-center gap-3">
                <MessageSquare className="h-5 w-5 text-[var(--spotza-emerald)]" />
                <div>
                  <p className="font-bold text-[var(--spotza-deep-forest)]">WhatsApp Updates (Optional)</p>
                  <p className="text-xs text-[var(--spotza-text-secondary)]">Receive booking passes on WhatsApp (Subject to provider setup)</p>
                </div>
              </div>
              <input
                type="checkbox"
                checked={whatsappEnabled}
                onChange={(e) => setWhatsappEnabled(e.target.checked)}
                className="h-4 w-4 rounded border-[var(--spotza-border-subtle)] text-[var(--spotza-emerald)] focus:ring-[var(--spotza-emerald)]"
              />
            </label>
          </div>
        </Card>

        {/* Categories */}
        <Card
          header={
            <h2 className="text-base font-bold text-[var(--spotza-deep-forest)]">
              Alert Categories
            </h2>
          }
        >
          <div className="space-y-4 text-sm">
            <label className="flex items-center justify-between gap-3 cursor-pointer">
              <div>
                <p className="font-bold text-[var(--spotza-deep-forest)]">Booking &amp; Parking Updates</p>
                <p className="text-xs text-[var(--spotza-text-secondary)]">Confirmations, reminders, and expiry alerts</p>
              </div>
              <input
                type="checkbox"
                checked={bookingAlerts}
                onChange={(e) => setBookingAlerts(e.target.checked)}
                className="h-4 w-4 rounded border-[var(--spotza-border-subtle)] text-[var(--spotza-emerald)] focus:ring-[var(--spotza-emerald)]"
              />
            </label>

            <Divider spacing="none" />

            <label className="flex items-center justify-between gap-3 cursor-pointer">
              <div>
                <p className="font-bold text-[var(--spotza-deep-forest)]">Payments &amp; Payout Receipts</p>
                <p className="text-xs text-[var(--spotza-text-secondary)]">Successful charges, refunds, and owner settlements</p>
              </div>
              <input
                type="checkbox"
                checked={paymentAlerts}
                onChange={(e) => setPaymentAlerts(e.target.checked)}
                className="h-4 w-4 rounded border-[var(--spotza-border-subtle)] text-[var(--spotza-emerald)] focus:ring-[var(--spotza-emerald)]"
              />
            </label>

            <Divider spacing="none" />

            <div className="flex items-center justify-between gap-3 opacity-80 cursor-not-allowed">
              <div>
                <p className="font-bold text-[var(--spotza-deep-forest)]">Account Security &amp; Sign-In (Mandatory)</p>
                <p className="text-xs text-[var(--spotza-text-secondary)]">Essential security notifications cannot be disabled</p>
              </div>
              <input type="checkbox" checked={securityAlerts} disabled className="h-4 w-4 rounded opacity-50" />
            </div>

            <Divider spacing="none" />

            <label className="flex items-center justify-between gap-3 cursor-pointer">
              <div>
                <p className="font-bold text-[var(--spotza-deep-forest)]">Promotions &amp; Pilot Offers</p>
                <p className="text-xs text-[var(--spotza-text-secondary)]">Discounts and promotional parking credits</p>
              </div>
              <input
                type="checkbox"
                checked={promotionalAlerts}
                onChange={(e) => setPromotionalAlerts(e.target.checked)}
                className="h-4 w-4 rounded border-[var(--spotza-border-subtle)] text-[var(--spotza-emerald)] focus:ring-[var(--spotza-emerald)]"
              />
            </label>
          </div>
        </Card>

        <Button variant="primary" size="lg" fullWidth type="submit">
          Save Notification Preferences
        </Button>
      </form>
    </Container>
  );
}
