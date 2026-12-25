import { useState } from 'react';
import {
  ArrowLeft,
  ArrowLeftRight,
  Bell,
  HelpCircle,
  Menu,
  X,
} from 'lucide-react';
import { useLocation, useNavigate } from 'react-router-dom';
import { RoleSwitcherModal } from '@/src/app/RoleSwitcherModal';
import {
  Avatar,
  Button,
  Container,
  IconButton,
  Logo,
} from '@/src/components';
import { DRIVER_NAV_ITEMS } from '@/src/constants/navigation';
import { DRIVER_ROUTES } from '@/src/constants/routes';
import { cn } from '@/src/utils/cn';

const DESKTOP_PRIMARY_IDS = [
  'driver-home',
  'driver-search',
  'driver-bookings',
  'driver-saved',
  'driver-vehicles',
] as const;

export function DriverHeader() {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [isRoleModalOpen, setIsRoleModalOpen] = useState(false);
  const [isMobileDrawerOpen, setIsMobileDrawerOpen] = useState(false);

  const isSubPage =
    pathname.startsWith(DRIVER_ROUTES.SEARCH) ||
    pathname.startsWith('/driver/parking/') ||
    pathname.startsWith(DRIVER_ROUTES.VEHICLES) ||
    pathname === DRIVER_ROUTES.NOTIFICATIONS ||
    pathname === DRIVER_ROUTES.HELP;

  const isNavActive = (path: string) => {
    if (path === DRIVER_ROUTES.HOME) {
      return (
        pathname === DRIVER_ROUTES.HOME ||
        pathname.startsWith('/driver/parking/')
      );
    }
    if (path === DRIVER_ROUTES.SEARCH) {
      return pathname.startsWith(DRIVER_ROUTES.SEARCH);
    }
    return pathname === path;
  };

  const desktopItems = DRIVER_NAV_ITEMS.filter((item) =>
    (DESKTOP_PRIMARY_IDS as readonly string[]).includes(item.id)
  );

  const coreDrawerItems = DRIVER_NAV_ITEMS.filter(
    (item) => item.section === 'primary'
  );
  const accountDrawerItems = DRIVER_NAV_ITEMS.filter(
    (item) => item.section === 'account'
  );

  const handleMobileNavigate = (path: string) => {
    setIsMobileDrawerOpen(false);
    navigate(path);
  };

  return (
    <>
      <header className="sticky top-0 z-30 border-b border-[var(--spotza-border-subtle)] bg-[var(--spotza-white)]/95 backdrop-blur-md">
        <Container
          maxWidth="xl"
          className="flex h-14 items-center justify-between gap-3 md:h-16 md:gap-6"
        >
          <div className="flex min-w-0 items-center gap-2">
            <IconButton
              ariaLabel="Open driver navigation menu"
              variant="ghost"
              size="sm"
              className="md:hidden -ml-2"
              icon={<Menu className="h-5 w-5" />}
              onClick={() => setIsMobileDrawerOpen(true)}
            />
            {isSubPage && (
              <IconButton
                ariaLabel="Go back"
                variant="ghost"
                size="sm"
                className="md:hidden"
                icon={<ArrowLeft className="h-5 w-5" />}
                onClick={() => navigate(-1)}
              />
            )}
            <button
              type="button"
              onClick={() => navigate(DRIVER_ROUTES.HOME)}
              className="inline-flex items-center rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--spotza-emerald)] focus-visible:ring-offset-2"
              aria-label="SPOTZA Driver Home"
            >
              <Logo size="sm" />
            </button>
          </div>

          <nav
            aria-label="Driver desktop navigation"
            className="hidden md:flex items-center gap-5 lg:gap-6"
          >
            {desktopItems.map((item) => {
              const active = isNavActive(item.path);
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => navigate(item.path)}
                  aria-current={active ? 'page' : undefined}
                  className={cn(
                    'relative whitespace-nowrap py-2 text-sm font-semibold transition-colors',
                    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--spotza-emerald)] rounded-md px-1',
                    active
                      ? 'text-[var(--spotza-deep-forest)]'
                      : 'text-[var(--spotza-text-secondary)] hover:text-[var(--spotza-deep-forest)]'
                  )}
                >
                  {item.shortLabel ?? item.label}
                  {active && (
                    <span
                      aria-hidden="true"
                      className="absolute right-1 bottom-0 left-1 h-0.5 rounded-full bg-[var(--spotza-emerald)]"
                    />
                  )}
                </button>
              );
            })}
          </nav>

          <div className="flex shrink-0 items-center gap-1 sm:gap-1.5">
            <IconButton
              ariaLabel="Notifications"
              variant="ghost"
              size="sm"
              icon={
                <Bell
                  className={cn(
                    'h-4 w-4',
                    pathname === DRIVER_ROUTES.NOTIFICATIONS
                      ? 'text-[var(--spotza-emerald)]'
                      : 'text-[var(--spotza-deep-forest)]'
                  )}
                />
              }
              onClick={() => navigate(DRIVER_ROUTES.NOTIFICATIONS)}
            />
            <IconButton
              ariaLabel="Help & Support"
              variant="ghost"
              size="sm"
              className="hidden sm:inline-flex"
              icon={
                <HelpCircle
                  className={cn(
                    'h-4 w-4',
                    pathname === DRIVER_ROUTES.HELP
                      ? 'text-[var(--spotza-emerald)]'
                      : 'text-[var(--spotza-deep-forest)]'
                  )}
                />
              }
              onClick={() => navigate(DRIVER_ROUTES.HELP)}
            />
            <Button
              variant="outline"
              size="sm"
              leftIcon={
                <ArrowLeftRight className="h-3.5 w-3.5 text-[var(--spotza-emerald)]" />
              }
              onClick={() => setIsRoleModalOpen(true)}
            >
              <span className="hidden min-[400px]:inline">Switch Role</span>
              <span className="min-[400px]:hidden">Role</span>
            </Button>
            <button
              type="button"
              onClick={() => navigate(DRIVER_ROUTES.PROFILE)}
              aria-label="Open driver profile"
              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--spotza-emerald)] focus-visible:ring-offset-2"
            >
              <Avatar name="Driver" size="sm" />
            </button>
          </div>
        </Container>
      </header>

      {/* Mobile Navigation Drawer containing all 8 Driver sections */}
      {isMobileDrawerOpen && (
        <div
          className="fixed inset-0 z-50 flex md:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Driver navigation drawer"
        >
          <div
            className="fixed inset-0 bg-black/40 backdrop-blur-xs"
            onClick={() => setIsMobileDrawerOpen(false)}
          />
          <aside className="relative z-10 flex w-72 max-w-[85vw] flex-col bg-[var(--spotza-white)] shadow-xl">
            <div className="flex h-14 items-center justify-between border-b border-[var(--spotza-border-subtle)] px-4">
              <div>
                <p className="text-sm font-bold text-[var(--spotza-deep-forest)]">
                  SPOTZA Driver
                </p>
                <p className="text-[11px] text-[var(--spotza-text-secondary)]">
                  Parking Discovery &amp; Trips
                </p>
              </div>
              <IconButton
                ariaLabel="Close driver menu"
                variant="ghost"
                size="sm"
                icon={<X className="h-5 w-5" />}
                onClick={() => setIsMobileDrawerOpen(false)}
              />
            </div>

            <nav className="flex-1 space-y-5 overflow-y-auto px-3 py-4">
              {[
                { title: 'Core Workspace', items: coreDrawerItems },
                { title: 'Account & Support', items: accountDrawerItems },
              ].map((group) => (
                <div key={group.title} className="space-y-1">
                  <p className="px-3 text-[11px] font-semibold tracking-wide text-[var(--spotza-text-secondary)]">
                    {group.title}
                  </p>
                  <div className="space-y-0.5">
                    {group.items.map((item) => {
                      const active = isNavActive(item.path);
                      const Icon = item.icon;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => handleMobileNavigate(item.path)}
                          aria-current={active ? 'page' : undefined}
                          className={cn(
                            'flex w-full min-h-[44px] items-center gap-3 rounded-xl px-3 py-2 text-left text-xs font-semibold transition-colors',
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
            </nav>

            <div className="border-t border-[var(--spotza-border-subtle)] p-3">
              <Button
                variant="outline"
                size="sm"
                fullWidth
                leftIcon={
                  <ArrowLeftRight className="h-3.5 w-3.5 text-[var(--spotza-emerald)]" />
                }
                onClick={() => {
                  setIsMobileDrawerOpen(false);
                  setIsRoleModalOpen(true);
                }}
              >
                Switch Role
              </Button>
            </div>
          </aside>
        </div>
      )}

      <RoleSwitcherModal
        isOpen={isRoleModalOpen}
        onClose={() => setIsRoleModalOpen(false)}
      />
    </>
  );
}
