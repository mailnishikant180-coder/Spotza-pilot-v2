import { ArrowRight, CheckCircle2 } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { appConfig } from '@/src/app/config';
import { Button, Logo } from '@/src/components';
import { BRAND } from '@/src/constants/brand';
import { DEV_ROUTES, DRIVER_ROUTES } from '@/src/constants/routes';

export function FoundationVerificationPage() {
  const navigate = useNavigate();

  return (
    <main className="flex min-h-screen w-full items-center justify-center bg-[var(--spotza-warm-white)] px-6 py-12 text-[var(--spotza-text-primary)]">
      <section
        aria-labelledby="spotza-brand-title"
        className="w-full max-w-md rounded-2xl border border-[var(--spotza-border-subtle)] bg-[var(--spotza-white)] p-10 text-center shadow-[0_8px_30px_rgba(16,45,37,0.05)]"
      >
        <div className="mb-6 flex justify-center">
          <Logo size="lg" variant="mark" />
        </div>

        <h1
          id="spotza-brand-title"
          className="text-3xl font-extrabold tracking-tight text-[var(--spotza-deep-forest)]"
        >
          {BRAND.name}
        </h1>

        <p className="mt-2 text-base font-medium text-[var(--spotza-secondary-green)]">
          {BRAND.tagline}
        </p>

        <div className="my-7 h-px w-full bg-[var(--spotza-border-subtle)]" />

        <p className="text-lg font-bold text-[var(--spotza-text-primary)]">
          {BRAND.foundationStatusMessage}
        </p>

        <div className="mt-5 inline-flex items-center justify-center gap-2 rounded-lg bg-[var(--spotza-mint)] px-3.5 py-2 text-xs font-semibold text-[var(--spotza-deep-forest)]">
          <CheckCircle2
            className="h-4 w-4 text-[var(--spotza-emerald)]"
            aria-hidden="true"
          />
          <span>
            {appConfig.isDevelopment ? 'Development Mode Active' : 'Build Verified'}
          </span>
          <span aria-hidden="true" className="text-[var(--spotza-text-secondary)]">
            ·
          </span>
          <span className="capitalize text-[var(--spotza-secondary-green)]">
            {appConfig.environment}
          </span>
        </div>

        <div className="mt-7 flex flex-col gap-3">
          <Button
            variant="primary"
            size="md"
            fullWidth
            rightIcon={<ArrowRight className="h-4 w-4" />}
            onClick={() => navigate(DRIVER_ROUTES.HOME)}
          >
            Open Driver Interface
          </Button>
          <Button
            variant="outline"
            size="sm"
            fullWidth
            rightIcon={<ArrowRight className="h-4 w-4" />}
            onClick={() => navigate(DEV_ROUTES.COMPONENT_SHOWCASE)}
          >
            Open UI Component Showcase
          </Button>
        </div>
      </section>
    </main>
  );
}
