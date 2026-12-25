import {
  BookOpen,
  CalendarCheck2,
  HelpCircle,
  Mail,
  MessageSquare,
  ShieldCheck,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { Button, Card, Container } from '@/src/components';
import { DRIVER_ROUTES, PUBLIC_ROUTES } from '@/src/constants/routes';

export function DriverHelpPage() {
  const navigate = useNavigate();

  return (
    <Container maxWidth="lg" className="space-y-6 py-6 sm:py-8">
      <header className="space-y-1 border-b border-[var(--spotza-border-subtle)] pb-5">
        <p className="text-xs font-semibold text-[var(--spotza-secondary-green)]">
          Driver · Help &amp; Support
        </p>
        <h1 className="text-2xl font-extrabold tracking-tight text-[var(--spotza-deep-forest)] sm:text-3xl">
          Driver Support &amp; Parking Help
        </h1>
        <p className="max-w-2xl text-sm text-[var(--spotza-text-secondary)]">
          Quick access to booking assistance, entry OTP guidance, cancellation
          policies, and direct SPOTZA support channels.
        </p>
      </header>

      <div className="grid gap-4 sm:grid-cols-2">
        <Card padding="lg" className="space-y-3">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--spotza-mint)]">
              <CalendarCheck2
                className="h-5 w-5 text-[var(--spotza-emerald)]"
                aria-hidden="true"
              />
            </div>
            <div>
              <h2 className="text-base font-bold text-[var(--spotza-deep-forest)]">
                Active Booking &amp; Entry OTP Help
              </h2>
              <p className="text-xs text-[var(--spotza-text-secondary)]">
                View entry verification codes, bay instructions, or cancel an
                upcoming reservation.
              </p>
            </div>
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={() => navigate(DRIVER_ROUTES.BOOKINGS)}
          >
            Go to My Bookings
          </Button>
        </Card>

        <Card padding="lg" className="space-y-3">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--spotza-mint)]">
              <BookOpen
                className="h-5 w-5 text-[var(--spotza-emerald)]"
                aria-hidden="true"
              />
            </div>
            <div>
              <h2 className="text-base font-bold text-[var(--spotza-deep-forest)]">
                Frequently Asked Questions
              </h2>
              <p className="text-xs text-[var(--spotza-text-secondary)]">
                Answers on hourly extensions, overstay rates, refunds, and EV
                charging access.
              </p>
            </div>
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={() => navigate(PUBLIC_ROUTES.FAQ)}
          >
            Browse Driver FAQ
          </Button>
        </Card>

        <Card padding="lg" className="space-y-3">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--spotza-mint)]">
              <Mail
                className="h-5 w-5 text-[var(--spotza-emerald)]"
                aria-hidden="true"
              />
            </div>
            <div>
              <h2 className="text-base font-bold text-[var(--spotza-deep-forest)]">
                Contact SPOTZA Support
              </h2>
              <p className="text-xs text-[var(--spotza-text-secondary)]">
                Reach the operations desk for urgent gate access or billing
                assistance.
              </p>
            </div>
          </div>
          <Button
            variant="primary"
            size="sm"
            onClick={() => navigate(PUBLIC_ROUTES.CONTACT)}
          >
            Contact Support Team
          </Button>
        </Card>

        <Card padding="lg" className="space-y-3">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--spotza-mint)]">
              <ShieldCheck
                className="h-5 w-5 text-[var(--spotza-emerald)]"
                aria-hidden="true"
              />
            </div>
            <div>
              <h2 className="text-base font-bold text-[var(--spotza-deep-forest)]">
                Alerts &amp; Safety Policies
              </h2>
              <p className="text-xs text-[var(--spotza-text-secondary)]">
                Check recent reservation alerts or review SPOTZA parking terms
                of service.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              size="sm"
              leftIcon={<MessageSquare className="h-3.5 w-3.5" />}
              onClick={() => navigate(DRIVER_ROUTES.NOTIFICATIONS)}
            >
              View Notifications
            </Button>
            <Button
              variant="ghost"
              size="sm"
              leftIcon={<HelpCircle className="h-3.5 w-3.5" />}
              onClick={() => navigate(PUBLIC_ROUTES.TERMS)}
            >
              Terms
            </Button>
          </div>
        </Card>
      </div>
    </Container>
  );
}
