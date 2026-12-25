import { useState, type ReactNode } from 'react';
import {
  ArrowLeftRight,
  Bell,
  LogOut,
  Menu,
  Monitor,
  ShieldCheck,
  X,
} from 'lucide-react';
import { useLocation, useNavigate } from 'react-router-dom';
import type { RoleNavItem } from '@/src/constants/navigation';
import {
  AUTH_ROUTES,
  NOTIFICATION_ROUTES,
  PUBLIC_ROUTES,
} from '@/src/constants/routes';
import {
  Avatar,
  Button,
  IconButton,
  Logo,
} from '@/src/components';
import { cn } from '@/src/utils/cn';

export interface DashboardSidebarShellProps {
  workspaceTitle: string;
  roleLabel: string;
  navItems: readonly RoleNavItem[];
  mobileQuickNavIds?: readonly string[];
  homePath: string;
  profilePath?: string;
  userDisplayName?: string;
  userEmail?: string;
  statusText?: string;
  webOnly?: boolean;
  onOpenRoleSwitcher: () => void;
  onSignOut?: () => Promise<void> | void;
  children: ReactNode;
}

const SECTION_LABELS: Record<NonNullable<RoleNavItem['section']>, string> = {
  primary: 'Core Workspace',
  operations: 'Operations',
  account: 'Account & Support',
  system: 'System & Governance',
};

const SECTION_ORDER: readonly NonNullable<RoleNavItem['section']>[] = [
  'primary',
  'operations',
  'account',
  'system',
];

export function DashboardSidebarShell({
  workspaceTitle,
  roleLabel,
  navItems,
  mobileQuickNavIds,
  homePath,
  profilePath,
  userDisplayName = 'SPOTZA Member',
  userEmail,
  statusText,
  webOnly = false,
  onOpenRoleSwitcher,
  onSignOut,
  children,
}: DashboardSidebarShellProps) {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [isMobileDrawerOpen, setIsMobileDrawerOpen] = useState(false);

  const activeItem =
    navItems.find((item) => item.path === pathname) ?? navItems[0];

  const groupedSections = SECTION_ORDER.map((sectionKey) => ({
    key: sectionKey,
    title: SECTION_LABELS[sectionKey],
    items: navItems.filter((item) => (item.section ?? 'primary') === sectionKey),
  })).filter((group) => group.items.length > 0);

  const quickBottomItems = mobileQuickNavIds
    ? navItems.filter((item) => mobileQuickNavIds.includes(item.id)).slice(0, 4)
    : navItems.slice(0, 4);

  const handleNavigate = (path: string) => {
    setIsMobileDrawerOpen(false);
    navigate(path);
  };

  const renderNavList = () => (
    <div className="space-y-5 px-3 py-4">
      {groupedSections.map((group) => (
        <div key={group.key} className="space-y-1">
          <p className="px-3 text-[11px] font-semibold tracking-wide text-[var(--spotza-text-secondary)]">
            {group.title}
          </p>
          <div className="space-y-0.5">
            {group.items.map((item) => {
              const active = pathname === item.path;
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleNavigate(item.path)}
                  aria-current={active ? 'page' : undefined}
                  className={cn(
                    'flex w-full min-h-[40px] items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-semibold transition-colors',
                    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--spotza-emerald)]',
                    active
                      ? 'bg-[var(--spotza-mint)] text-[var(--spotza-deep-forest)]'
                      : 'text-[var(--spotza-text-secondary)] hover:bg-[var(--spotza-warm-white)] hover:text-[var(--spotza-deep-forest)]'
                  )}
                >
                  <Icon
                    className={cn(
                      'h-4 w-4 shrink-0',
                      active
                        ? 'text-[var(--spotza-emerald)]'
                        : 'text-[var(--spotza-text-secondary)]'
                    )}
                    aria-hidden="true"
                  />
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );

  return (
    <div className="min-h-screen bg-[var(--spotza-warm-white)] text-[var(--spotza-text-primary)]">
      {/* Web-Only Guard for Admin Command Centre on narrow mobile viewports */}
      {webOnly && (
        <div className="flex min-h-screen flex-col items-center justify-center p-6 text-center md:hidden">
          <div className="w-full max-w-sm space-y-5 rounded-2xl border border-[var(--spotza-border-subtle)] bg-[var(--spotza-white)] p-6 shadow-sm">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--spotza-mint)] text-[var(--spotza-deep-forest)]">
              <Monitor className="h-6 w-6 text-[var(--spotza-emerald)]" />
            </div>
            <div className="space-y-2">
              <h1 className="text-lg font-extrabold text-[var(--spotza-deep-forest)]">
                Desktop Web Browser Required
              </h1>
              <p className="text-xs leading-relaxed text-[var(--spotza-text-secondary)]">
                SPOTZA Admin Command Centre is strictly a web-only desktop
                console. Please open this URL on a desktop or tablet browser
                (minimum width 768px) to access administrative controls.
              </p>
            </div>
            <div className="flex flex-col gap-2">
              <Button
                variant="primary"
                size="md"
                fullWidth
                onClick={onOpenRoleSwitcher}
              >
                Switch to Mobile Interface
              </Button>
              <Button
                variant="outline"
                size="md"
                fullWidth
                onClick={() => navigate(PUBLIC_ROUTES.HOME)}
              >
                Return to Home
              </Button>
              {onSignOut && (
                <Button
                  variant="ghost"
                  size="sm"
                  fullWidth
                  onClick={() => void onSignOut()}
                >
                  Sign Out
                </Button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Main Responsive Workspace Grid */}
      <div className={cn('min-h-screen', webOnly ? 'hidden md:flex' : 'flex')}>
        {/* Desktop Sidebar */}
        <aside
          aria-label={`${roleLabel} navigation sidebar`}
          className={cn(
            'sticky top-0 hidden h-screen w-64 shrink-0 flex-col border-r border-[var(--spotza-border-subtle)] bg-[var(--spotza-white)]',
            webOnly ? 'md:flex' : 'lg:flex'
          )}
        >
          <div className="flex h-16 items-center justify-between border-b border-[var(--spotza-border-subtle)] px-5">
            <button
              type="button"
              onClick={() => navigate(homePath)}
              className="inline-flex items-center rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--spotza-emerald)]"
              aria-label={`SPOTZA ${workspaceTitle}`}
            >
              <Logo size="sm" />
            </button>
          </div>

          <div className="border-b border-[var(--spotza-border-subtle)] px-5 py-3">
            <p className="text-xs font-bold text-[var(--spotza-deep-forest)]">
              {workspaceTitle}
            </p>
            <p className="mt-0.5 text-[11px] text-[var(--spotza-text-secondary)]">
              {roleLabel}
              {statusText ? ` · ${statusText}` : ''}
            </p>
          </div>

          <nav
            aria-label={`${roleLabel} sidebar links`}
            className="flex-1 overflow-y-auto"
          >
            {renderNavList()}
          </nav>

          <div className="border-t border-[var(--spotza-border-subtle)] p-3 space-y-1.5">
            <Button
              variant="outline"
              size="sm"
              fullWidth
              leftIcon={
                <ArrowLeftRight className="h-3.5 w-3.5 text-[var(--spotza-emerald)]" />
              }
              onClick={onOpenRoleSwitcher}
            >
              Switch Role
            </Button>
            {onSignOut && (
              <Button
                variant="ghost"
                size="sm"
                fullWidth
                leftIcon={<LogOut className="h-3.5 w-3.5" />}
                onClick={() => void onSignOut()}
              >
                Sign Out
              </Button>
            )}
          </div>
        </aside>

        {/* Main Content Column */}
        <div className="flex min-w-0 flex-1 flex-col">
          {/* Top Bar */}
          <header className="sticky top-0 z-30 border-b border-[var(--spotza-border-subtle)] bg-[var(--spotza-white)]/95 backdrop-blur-md">
            <div className="flex h-14 items-center justify-between gap-3 px-4 sm:px-6 md:h-16">
              {/* Left: Mobile Menu / Brand + Current Section Title */}
              <div className="flex min-w-0 items-center gap-3">
                {!webOnly && (
                  <IconButton
                    ariaLabel={`Open ${roleLabel} navigation menu`}
                    variant="ghost"
                    size="sm"
                    className="lg:hidden -ml-1.5"
                    icon={<Menu className="h-5 w-5" />}
                    onClick={() => setIsMobileDrawerOpen(true)}
                  />
                )}
                {!webOnly && (
                  <button
                    type="button"
                    onClick={() => navigate(homePath)}
                    className="inline-flex items-center lg:hidden"
                    aria-label={`SPOTZA ${workspaceTitle}`}
                  >
                    <Logo size="sm" />
                  </button>
                )}
                <div className="hidden min-w-0 sm:flex items-center gap-2 text-xs text-[var(--spotza-text-secondary)]">
                  <span className="font-semibold text-[var(--spotza-deep-forest)] whitespace-nowrap">
                    {workspaceTitle}
                  </span>
                  <span aria-hidden="true">/</span>
                  <span className="truncate font-medium text-[var(--spotza-text-secondary)]">
                    {activeItem?.label ?? 'Overview'}
                  </span>
                </div>
              </div>

              {/* Right: Account Context & Quick Actions */}
              <div className="flex shrink-0 items-center gap-2">
                {userEmail && (
                  <span className="hidden xl:inline-flex items-center gap-1.5 text-xs font-medium text-[var(--spotza-text-secondary)]">
                    <ShieldCheck className="h-3.5 w-3.5 text-[var(--spotza-emerald)]" />
                    <span className="max-w-[200px] truncate">{userEmail}</span>
                  </span>
                )}
                <IconButton
                  ariaLabel="Notifications Inbox"
                  variant="ghost"
                  size="sm"
                  icon={
                    <Bell className="h-4 w-4 text-[var(--spotza-deep-forest)]" />
                  }
                  onClick={() => navigate(NOTIFICATION_ROUTES.INBOX)}
                />
                <Button
                  variant="outline"
                  size="sm"
                  className={cn(webOnly ? 'md:hidden' : 'lg:hidden')}
                  leftIcon={
                    <ArrowLeftRight className="h-3.5 w-3.5 text-[var(--spotza-emerald)]" />
                  }
                  onClick={onOpenRoleSwitcher}
                >
                  <span className="hidden min-[400px]:inline">Switch Role</span>
                  <span className="min-[400px]:hidden">Role</span>
                </Button>
                {profilePath ? (
                  <button
                    type="button"
                    onClick={() => navigate(profilePath)}
                    aria-label={`Open ${roleLabel} Profile`}
                    className="inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--spotza-emerald)]"
                  >
                    <Avatar name={userDisplayName} size="sm" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => navigate(AUTH_ROUTES.ACCOUNT)}
                    aria-label="Account Settings"
                    className="inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--spotza-emerald)]"
                  >
                    <Avatar name={userDisplayName} size="sm" />
                  </button>
                )}
              </div>
            </div>
          </header>

          {/* Main Workspace Content */}
          <main className={cn('flex-1', webOnly ? 'pb-12' : 'pb-20 lg:pb-12')}>
            {children}
          </main>
        </div>
      </div>

      {/* Mobile Navigation Drawer (Owner & Operator only) */}
      {!webOnly && isMobileDrawerOpen && (
        <div
          className="fixed inset-0 z-50 flex lg:hidden"
          role="dialog"
          aria-modal="true"
          aria-label={`${roleLabel} navigation drawer`}
        >
          <div
            className="fixed inset-0 bg-black/40 backdrop-blur-xs"
            onClick={() => setIsMobileDrawerOpen(false)}
          />
          <aside className="relative z-10 flex w-72 max-w-[85vw] flex-col bg-[var(--spotza-white)] shadow-xl">
            <div className="flex h-14 items-center justify-between border-b border-[var(--spotza-border-subtle)] px-4">
              <div className="min-w-0">
                <p className="truncate text-sm font-bold text-[var(--spotza-deep-forest)]">
                  {workspaceTitle}
                </p>
                <p className="truncate text-[11px] text-[var(--spotza-text-secondary)]">
                  {roleLabel}
                </p>
              </div>
              <IconButton
                ariaLabel="Close navigation menu"
                variant="ghost"
                size="sm"
                icon={<X className="h-5 w-5" />}
                onClick={() => setIsMobileDrawerOpen(false)}
              />
            </div>
            <nav className="flex-1 overflow-y-auto">{renderNavList()}</nav>
            <div className="border-t border-[var(--spotza-border-subtle)] p-3 space-y-2">
              <Button
                variant="outline"
                size="sm"
                fullWidth
                leftIcon={
                  <ArrowLeftRight className="h-3.5 w-3.5 text-[var(--spotza-emerald)]" />
                }
                onClick={() => {
                  setIsMobileDrawerOpen(false);
                  onOpenRoleSwitcher();
                }}
              >
                Switch Role
              </Button>
              {onSignOut && (
                <Button
                  variant="ghost"
                  size="sm"
                  fullWidth
                  leftIcon={<LogOut className="h-3.5 w-3.5" />}
                  onClick={() => {
                    setIsMobileDrawerOpen(false);
                    void onSignOut();
                  }}
                >
                  Sign Out
                </Button>
              )}
            </div>
          </aside>
        </div>
      )}

      {/* Mobile Bottom Navigation Bar (Owner & Operator only, compact <= 15% sticky height) */}
      {!webOnly && (
        <nav
          aria-label={`${roleLabel} mobile quick navigation`}
          className="fixed right-0 bottom-0 left-0 z-40 border-t border-[var(--spotza-border-subtle)] bg-[var(--spotza-white)]/95 backdrop-blur-md lg:hidden"
        >
          <div className="mx-auto grid h-14 max-w-lg grid-cols-5 items-center px-1">
            {quickBottomItems.map((item) => {
              const active = pathname === item.path;
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => navigate(item.path)}
                  aria-current={active ? 'page' : undefined}
                  className={cn(
                    'flex min-h-[44px] flex-col items-center justify-center gap-0.5 rounded-xl px-1 py-1 text-[10px] font-semibold transition-colors',
                    active
                      ? 'text-[var(--spotza-deep-forest)]'
                      : 'text-[var(--spotza-text-secondary)]'
                  )}
                >
                  <Icon
                    className={cn(
                      'h-4 w-4',
                      active && 'text-[var(--spotza-emerald)]'
                    )}
                    aria-hidden="true"
                  />
                  <span className="truncate max-w-full">
                    {item.shortLabel ?? item.label}
                  </span>
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => setIsMobileDrawerOpen(true)}
              className="flex min-h-[44px] flex-col items-center justify-center gap-0.5 rounded-xl px-1 py-1 text-[10px] font-semibold text-[var(--spotza-text-secondary)]"
            >
              <Menu className="h-4 w-4" aria-hidden="true" />
              <span>More</span>
            </button>
          </div>
        </nav>
      )}
    </div>
  );
}
