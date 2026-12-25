import { Compass, Home, MapPinOff, ShieldCheck } from 'lucide-react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '@/src/app/AuthContext';
import { Badge, Button, Card, Container, Logo } from '@/src/components';
import {
  AUTH_ROUTES,
  DRIVER_ROUTES,
  PUBLIC_ROUTES,
} from '@/src/constants/routes';

export function NotFoundPage() {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const { isAuthenticated } = useAuth();

  return (
    <main className="flex min-h-screen items-center bg-[var(--spotza-warm-white)] py-12 text-[var(--spotza-text-primary)]">
      <Container maxWidth="md">
        <Card
          padding="lg"
          className="border-[var(--spotza-border-subtle)] shadow-[0_12px_32px_rgba(16,45,37,0.06)]"
        >
          <div className="flex flex-col items-center space-y-6 text-center">
            <Logo size="md" />

            <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-[var(--spotza-mint)] text-[var(--spotza-deep-forest)]">
              <MapPinOff className="h-8 w-8 text-[var(--spotza-emerald)]" />
            </div>

            <div className="space-y-2">
              <Badge variant="warning" showIcon={false}>
                404 · Route Not Found
              </Badge>
              <h1 className="text-2xl font-extrabold tracking-tight text-[var(--spotza-deep-forest)] sm:text-3xl">
                We couldn&apos;t find that SPOTZA page
              </h1>
              <p className="mx-auto max-w-md text-sm leading-relaxed text-[var(--spotza-text-secondary)]">
                The route{' '}
                <code className="rounded bg-[var(--spotza-warm-white)] px-1.5 py-0.5 font-mono text-xs text-[var(--spotza-deep-forest)]">
                  {pathname}
                </code>{' '}
                does not match an active page. Choose a verified workspace below
                to continue.
              </p>
            </div>

            <div className="flex w-full flex-col justify-center gap-3 sm:flex-row">
              <Button
                variant="primary"
                size="md"
                leftIcon={<Home className="h-4 w-4" />}
                onClick={() => navigate(PUBLIC_ROUTES.HOME)}
              >
                Return Home
              </Button>
              <Button
                variant="outline"
                size="md"
                leftIcon={<Compass className="h-4 w-4 text-[var(--spotza-emerald)]" />}
                onClick={() => navigate(DRIVER_ROUTES.HOME)}
              >
                Open Driver Discovery
              </Button>
              <Button
                variant="ghost"
                size="md"
                leftIcon={<ShieldCheck className="h-4 w-4 text-[var(--spotza-emerald)]" />}
                onClick={() =>
                  navigate(
                    isAuthenticated
                      ? AUTH_ROUTES.ROLE_SELECTION
                      : AUTH_ROUTES.SIGN_IN
                  )
                }
              >
                {isAuthenticated ? 'Role Selection' : 'Sign In'}
              </Button>
            </div>
          </div>
        </Card>
      </Container>
    </main>
  );
}
