import { useEffect, useState } from 'react';
import { ArrowLeftRight, Bell, Menu, X } from 'lucide-react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '@/src/app/AuthContext';
import { RoleSwitcherModal } from '@/src/app/RoleSwitcherModal';
import { Button, Container, IconButton, Logo } from '@/src/components';
import {
  AUTH_ROUTES,
  DRIVER_ROUTES,
  NOTIFICATION_ROUTES,
  PUBLIC_ROUTES,
} from '@/src/constants/routes';
import { cn } from '@/src/utils/cn';

const PUBLIC_NAV_LINKS = [
  { label: 'Home', to: PUBLIC_ROUTES.HOME },
  { label: 'Find Parking', to: PUBLIC_ROUTES.FIND_PARKING },
  { label: 'List Your Space', to: PUBLIC_ROUTES.LIST_YOUR_SPACE },
  { label: 'Business Partners', to: PUBLIC_ROUTES.BUSINESS_PARTNERS },
  { label: 'How It Works', to: PUBLIC_ROUTES.HOW_IT_WORKS },
  { label: 'About Us', to: PUBLIC_ROUTES.ABOUT },
] as const;

export function PublicHeader() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const { isAuthenticated } = useAuth();
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [isRoleModalOpen, setIsRoleModalOpen] = useState(false);

  useEffect(() => {
    setIsMobileMenuOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!isMobileMenuOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsMobileMenuOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isMobileMenuOpen]);

  return (
    <>
      <header className="sticky top-0 z-40 border-b border-[var(--spotza-border-subtle)] bg-[var(--spotza-white)]/95 backdrop-blur-md">
        <Container
          maxWidth="xl"
          className="flex h-16 items-center justify-between gap-6"
        >
          <Link
            to={PUBLIC_ROUTES.HOME}
            aria-label="SPOTZA Home"
            className="inline-flex shrink-0 items-center rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--spotza-emerald)] focus-visible:ring-offset-2"
          >
            <Logo size="sm" />
          </Link>

          <nav
            aria-label="Primary public navigation"
            className="hidden xl:flex items-center gap-5"
          >
            {PUBLIC_NAV_LINKS.map((link) => {
              const active = pathname === link.to;
              return (
                <Link
                  key={link.to}
                  to={link.to}
                  aria-current={active ? 'page' : undefined}
                  className={cn(
                    'whitespace-nowrap shrink-0 py-1.5 text-sm font-semibold transition-colors rounded-md px-1',
                    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--spotza-emerald)]',
                    active
                      ? 'text-[var(--spotza-deep-forest)] underline decoration-[var(--spotza-emerald)] decoration-2 underline-offset-8'
                      : 'text-[var(--spotza-text-secondary)] hover:text-[var(--spotza-deep-forest)]'
                  )}
                >
                  {link.label}
                </Link>
              );
            })}

            {isAuthenticated ? (
              <Link
                to={AUTH_ROUTES.ROLE_SELECTION}
                aria-current={
                  pathname === AUTH_ROUTES.ROLE_SELECTION ? 'page' : undefined
                }
                className="whitespace-nowrap shrink-0 py-1.5 text-sm font-semibold text-[var(--spotza-secondary-green)] transition-colors hover:text-[var(--spotza-deep-forest)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--spotza-emerald)] rounded-md px-1"
              >
                Role Selection
              </Link>
            ) : (
              <Link
                to={AUTH_ROUTES.SIGN_IN}
                aria-current={pathname === AUTH_ROUTES.SIGN_IN ? 'page' : undefined}
                className="whitespace-nowrap shrink-0 py-1.5 text-sm font-semibold text-[var(--spotza-text-secondary)] transition-colors hover:text-[var(--spotza-deep-forest)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--spotza-emerald)] rounded-md px-1"
              >
                Sign In
              </Link>
            )}
          </nav>

          <div className="flex shrink-0 items-center gap-2.5">
            {isAuthenticated && (
              <>
                <IconButton
                  ariaLabel="Notifications Inbox"
                  variant="ghost"
                  size="sm"
                  icon={<Bell className="h-4 w-4 text-[var(--spotza-deep-forest)]" />}
                  onClick={() => navigate(NOTIFICATION_ROUTES.INBOX)}
                />
                <Button
                  variant="outline"
                  size="sm"
                  leftIcon={
                    <ArrowLeftRight className="h-3.5 w-3.5 text-[var(--spotza-emerald)]" />
                  }
                  onClick={() => setIsRoleModalOpen(true)}
                  className="hidden sm:inline-flex"
                >
                  Switch Role
                </Button>
              </>
            )}

            <Button
              variant="primary"
              size="sm"
              onClick={() => navigate(DRIVER_ROUTES.HOME)}
              className="hidden sm:inline-flex"
            >
              Find Parking
            </Button>

            <IconButton
              ariaLabel={
                isMobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'
              }
              aria-expanded={isMobileMenuOpen}
              aria-controls="spotza-public-mobile-nav"
              variant="ghost"
              size="md"
              className="xl:hidden"
              icon={
                isMobileMenuOpen ? (
                  <X className="h-5 w-5" />
                ) : (
                  <Menu className="h-5 w-5" />
                )
              }
              onClick={() => setIsMobileMenuOpen((prev) => !prev)}
            />
          </div>
        </Container>

        {isMobileMenuOpen && (
          <div
            id="spotza-public-mobile-nav"
            className="border-t border-[var(--spotza-border-subtle)] bg-[var(--spotza-white)] xl:hidden"
          >
            <Container maxWidth="xl" className="space-y-3 py-4">
              <nav
                aria-label="Mobile public navigation"
                className="grid gap-1 sm:grid-cols-2"
              >
                {PUBLIC_NAV_LINKS.map((link) => {
                  const active = pathname === link.to;
                  return (
                    <Link
                      key={link.to}
                      to={link.to}
                      aria-current={active ? 'page' : undefined}
                      className={cn(
                        'flex min-h-[44px] items-center rounded-xl px-3.5 text-sm font-semibold transition-colors',
                        active
                          ? 'bg-[var(--spotza-mint)] text-[var(--spotza-deep-forest)]'
                          : 'text-[var(--spotza-text-secondary)] hover:bg-[var(--spotza-warm-white)] hover:text-[var(--spotza-deep-forest)]'
                      )}
                    >
                      {link.label}
                    </Link>
                  );
                })}

                <Link
                  to={
                    isAuthenticated
                      ? AUTH_ROUTES.ROLE_SELECTION
                      : AUTH_ROUTES.SIGN_IN
                  }
                  className="flex min-h-[44px] items-center rounded-xl px-3.5 text-sm font-semibold text-[var(--spotza-secondary-green)] hover:bg-[var(--spotza-warm-white)]"
                >
                  {isAuthenticated ? 'Role Selection' : 'Sign In / Create Account'}
                </Link>
              </nav>

              <div className="flex flex-col gap-2 border-t border-[var(--spotza-border-subtle)] pt-3 sm:flex-row">
                <Button
                  variant="primary"
                  size="md"
                  fullWidth
                  onClick={() => {
                    setIsMobileMenuOpen(false);
                    navigate(DRIVER_ROUTES.HOME);
                  }}
                >
                  Find Parking
                </Button>
                {isAuthenticated ? (
                  <Button
                    variant="outline"
                    size="md"
                    fullWidth
                    leftIcon={
                      <ArrowLeftRight className="h-4 w-4 text-[var(--spotza-emerald)]" />
                    }
                    onClick={() => {
                      setIsMobileMenuOpen(false);
                      setIsRoleModalOpen(true);
                    }}
                  >
                    Switch Role
                  </Button>
                ) : (
                  <Button
                    variant="outline"
                    size="md"
                    fullWidth
                    onClick={() => {
                      setIsMobileMenuOpen(false);
                      navigate(AUTH_ROUTES.SIGN_IN);
                    }}
                  >
                    Sign In
                  </Button>
                )}
              </div>
            </Container>
          </div>
        )}
      </header>

      <RoleSwitcherModal
        isOpen={isRoleModalOpen}
        onClose={() => setIsRoleModalOpen(false)}
      />
    </>
  );
}
