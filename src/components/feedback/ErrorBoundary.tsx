import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, Home, RefreshCw } from 'lucide-react';
import { BRAND } from '@/src/constants/brand';
import { PUBLIC_ROUTES } from '@/src/constants/routes';

export interface ErrorBoundaryProps {
  children: ReactNode;
  fallbackTitle?: string;
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string | null;
}

/**
 * Root React ErrorBoundary so unexpected runtime exceptions render a
 * recoverable SPOTZA interface rather than a blank screen.
 */
export class ErrorBoundary extends Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  public state: ErrorBoundaryState = {
    hasError: false,
    errorMessage: null,
  };

  public static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error.message || 'An unexpected interface error occurred.',
    };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo): void {
    if (import.meta.env.DEV) {
      console.error('SPOTZA ErrorBoundary caught an error:', error, errorInfo);
    }
  }

  private handleReload = () => {
    window.location.reload();
  };

  private handleGoHome = () => {
    this.setState({ hasError: false, errorMessage: null });
    window.location.assign(PUBLIC_ROUTES.HOME);
  };

  public render(): ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <main className="flex min-h-screen items-center justify-center bg-[var(--spotza-warm-white)] px-4 py-12 text-[var(--spotza-text-primary)]">
        <section
          role="alert"
          className="w-full max-w-lg rounded-2xl border border-[var(--spotza-border-subtle)] bg-[var(--spotza-white)] p-8 shadow-[0_12px_32px_rgba(16,45,37,0.08)]"
        >
          <div className="mb-4 inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-[#FEF2F2] text-[#B91C1C]">
            <AlertTriangle className="h-6 w-6" aria-hidden="true" />
          </div>
          <p className="text-xs font-bold tracking-wide text-[var(--spotza-secondary-green)] uppercase">
            {BRAND.name} Recovery Mode
          </p>
          <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-[var(--spotza-deep-forest)]">
            {this.props.fallbackTitle ?? 'Something went wrong while loading this view'}
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-[var(--spotza-text-secondary)]">
            {this.state.errorMessage ??
              'An unexpected runtime error prevented this screen from rendering cleanly.'}
          </p>

          <div className="mt-6 flex flex-wrap gap-3">
            <button
              type="button"
              onClick={this.handleReload}
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-[var(--spotza-emerald)] px-4 text-sm font-semibold text-[var(--spotza-deep-forest)] transition-colors hover:bg-[#1BB574] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--spotza-emerald)]"
            >
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
              Reload Page
            </button>
            <button
              type="button"
              onClick={this.handleGoHome}
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-[var(--spotza-deep-forest)]/20 bg-[var(--spotza-white)] px-4 text-sm font-semibold text-[var(--spotza-deep-forest)] transition-colors hover:bg-[var(--spotza-warm-white)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--spotza-emerald)]"
            >
              <Home className="h-4 w-4" aria-hidden="true" />
              Return Home
            </button>
          </div>
        </section>
      </main>
    );
  }
}
