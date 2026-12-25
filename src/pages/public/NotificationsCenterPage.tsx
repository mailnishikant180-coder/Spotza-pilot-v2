import { useState } from 'react';
import {
  CheckCheck,
  ChevronRight,
  Inbox,
  Settings,
  Trash2,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '@/src/app/AuthContext';
import {
  Alert,
  Badge,
  Button,
  Card,
  Container,
} from '@/src/components';
import {
  AUTH_ROUTES,
  DRIVER_ROUTES,
  NOTIFICATION_ROUTES,
  OWNER_ROUTES,
} from '@/src/constants/routes';
import { cn } from '@/src/utils/cn';

export interface NotificationItem {
  id: string;
  category: 'booking' | 'payment' | 'payout' | 'security' | 'system';
  title: string;
  message: string;
  actionUrl?: string;
  isRead: boolean;
  createdAt: string;
}

const INITIAL_NOTIFICATIONS: readonly NotificationItem[] = [
  {
    id: 'notif-1',
    category: 'booking',
    title: 'Booking Confirmed · Nehru Place District Hub',
    message: 'Sample preview: Your parking reservation for Car (DL-01-AB-1234) on Dec 16 at 09:00 AM is confirmed. Bay #A-14 allocated.',
    actionUrl: DRIVER_ROUTES.BOOKINGS,
    isRead: false,
    createdAt: '10 mins ago',
  },
  {
    id: 'notif-2',
    category: 'payment',
    title: 'Sample Payment Preview (₹354.00)',
    message: 'Sample receipt preview for booking REF-89412. Live payment gateway receipts will populate once billing webhooks are enabled.',
    actionUrl: DRIVER_ROUTES.BOOKINGS,
    isRead: false,
    createdAt: '12 mins ago',
  },
  {
    id: 'notif-3',
    category: 'security',
    title: 'Account Security Alert',
    message: 'A new session was initialized on this device. Review security settings in Account & Profile.',
    actionUrl: AUTH_ROUTES.ACCOUNT,
    isRead: true,
    createdAt: '2 hours ago',
  },
  {
    id: 'notif-4',
    category: 'payout',
    title: 'Sample Owner Payout Preview (₹14,200.00)',
    message: 'Sample payout settlement preview for illustrative bank account •••• 4589.',
    actionUrl: OWNER_ROUTES.EARNINGS,
    isRead: true,
    createdAt: 'Yesterday',
  },
];

export function NotificationsCenterPage() {
  const navigate = useNavigate();
  useAuth();
  const [notifications, setNotifications] = useState<NotificationItem[]>(() => [
    ...INITIAL_NOTIFICATIONS,
  ]);
  const [filterCategory, setFilterCategory] = useState<string>('all');

  const unreadCount = notifications.filter((n) => !n.isRead).length;

  const handleMarkAsRead = (id: string) => {
    setNotifications((prev) =>
      prev.map((n) => (n.id === id ? { ...n, isRead: true } : n))
    );
  };

  const handleMarkAllAsRead = () => {
    setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
  };

  const handleClearAll = () => {
    setNotifications([]);
  };

  const filtered = notifications.filter((n) => {
    if (filterCategory === 'all') return true;
    return n.category === filterCategory;
  });

  return (
    <Container maxWidth="lg" className="space-y-6 py-6 sm:py-8">
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--spotza-border-subtle)] pb-6">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="success">SPOTZA Communication Centre</Badge>
            <Badge variant="warning" showIcon={false}>
              Sample Preview Feed
            </Badge>
            {unreadCount > 0 && (
              <Badge variant="error" showIcon={false}>
                {unreadCount} Unread
              </Badge>
            )}
          </div>
          <h1 className="text-2xl font-extrabold tracking-tight text-[var(--spotza-deep-forest)] sm:text-3xl">
            Notifications &amp; Alerts
          </h1>
          <p className="text-xs text-[var(--spotza-text-secondary)] sm:text-sm">
            Transactional updates, booking confirmations, payment receipts, and security alerts.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            leftIcon={<Settings className="h-4 w-4" />}
            onClick={() => navigate(NOTIFICATION_ROUTES.SETTINGS)}
          >
            Preferences
          </Button>
          {unreadCount > 0 && (
            <Button
              variant="outline"
              size="sm"
              leftIcon={<CheckCheck className="h-4 w-4 text-[var(--spotza-emerald)]" />}
              onClick={handleMarkAllAsRead}
            >
              Mark All Read
            </Button>
          )}
          {notifications.length > 0 && (
            <Button
              variant="ghost"
              size="sm"
              leftIcon={<Trash2 className="h-4 w-4 text-red-500" />}
              onClick={handleClearAll}
            >
              Clear All
            </Button>
          )}
        </div>
      </header>

      <Alert variant="info" title="Sample Notification Feed (Local Preview)">
        Items shown below are sample preview notifications managed in local
        browser state until the database notifications table and delivery
        workers are connected.
      </Alert>

      {/* Category filter tabs */}
      <div className="flex flex-wrap gap-2">
        {['all', 'booking', 'payment', 'payout', 'security'].map((cat) => (
          <button
            key={cat}
            type="button"
            onClick={() => setFilterCategory(cat)}
            className={cn(
              'rounded-xl border px-3 py-1.5 text-xs font-semibold capitalize transition-colors',
              filterCategory === cat
                ? 'border-[var(--spotza-emerald)] bg-[var(--spotza-mint)] text-[var(--spotza-deep-forest)]'
                : 'border-[var(--spotza-border-subtle)] bg-[var(--spotza-white)] text-[var(--spotza-text-secondary)] hover:text-[var(--spotza-deep-forest)]'
            )}
          >
            {cat}
          </button>
        ))}
      </div>

      {filtered.length === 0 ? (
        <Card padding="lg">
          <div className="flex flex-col items-center justify-center py-10 text-center">
            <Inbox className="h-10 w-10 text-[var(--spotza-text-secondary)] opacity-60 mb-2" />
            <h2 className="text-base font-bold text-[var(--spotza-deep-forest)]">No Notifications</h2>
            <p className="mt-1 text-xs text-[var(--spotza-text-secondary)] max-w-sm">
              You are all caught up! New booking confirmations and payment alerts will appear here.
            </p>
          </div>
        </Card>
      ) : (
        <div className="space-y-3">
          {filtered.map((item) => (
            <Card
              key={item.id}
              padding="md"
              className={cn(
                'transition-all',
                !item.isRead ? 'border-[var(--spotza-emerald)]/60 bg-[var(--spotza-mint)]/15' : 'border-[var(--spotza-border-subtle)]'
              )}
            >
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    {!item.isRead && (
                      <span className="inline-block h-2 w-2 rounded-full bg-[var(--spotza-emerald)]" />
                    )}
                    <Badge variant="info" showIcon={false}>
                      {item.category.toUpperCase()}
                    </Badge>
                    <span className="text-[11px] text-[var(--spotza-text-secondary)]">
                      {item.createdAt}
                    </span>
                  </div>
                  <h3 className="text-sm font-bold text-[var(--spotza-deep-forest)]">
                    {item.title}
                  </h3>
                  <p className="text-xs leading-relaxed text-[var(--spotza-text-secondary)]">
                    {item.message}
                  </p>
                </div>

                <div className="flex shrink-0 items-center gap-2 self-end sm:self-center">
                  {!item.isRead && (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => handleMarkAsRead(item.id)}
                    >
                      Mark Read
                    </Button>
                  )}
                  {item.actionUrl && (
                    <Button
                      variant="outline"
                      size="sm"
                      rightIcon={<ChevronRight className="h-3.5 w-3.5" />}
                      onClick={() => navigate(item.actionUrl!)}
                    >
                      View
                    </Button>
                  )}
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}
    </Container>
  );
}
