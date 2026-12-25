import { ArrowLeft, ArrowRight, Layers } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { Alert, Button, Card, Container } from '@/src/components';

export interface WorkspaceSectionShellProps {
  title: string;
  roleLabel: string;
  description: string;
  overviewPath: string;
  overviewLabel?: string;
  secondaryAction?: {
    label: string;
    path: string;
  };
  permissionNote?: string;
}

/**
 * Clean, honest workspace route shell for navigation items whose domain
 * modules are scheduled for upcoming implementation chunks.
 * Avoids fabricated metrics or fake operational workflows.
 */
export function WorkspaceSectionShell({
  title,
  roleLabel,
  description,
  overviewPath,
  overviewLabel = 'Return to Overview',
  secondaryAction,
  permissionNote,
}: WorkspaceSectionShellProps) {
  const navigate = useNavigate();

  return (
    <Container maxWidth="lg" className="space-y-6 py-6 sm:py-8">
      <div className="flex flex-col gap-3 border-b border-[var(--spotza-border-subtle)] pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1">
          <p className="text-xs font-semibold text-[var(--spotza-secondary-green)]">
            {roleLabel} · Navigation Foundation
          </p>
          <h1 className="text-2xl font-extrabold tracking-tight text-[var(--spotza-deep-forest)] sm:text-3xl">
            {title}
          </h1>
          <p className="max-w-2xl text-sm text-[var(--spotza-text-secondary)]">
            {description}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            leftIcon={<ArrowLeft className="h-4 w-4" />}
            onClick={() => navigate(overviewPath)}
          >
            {overviewLabel}
          </Button>
          {secondaryAction && (
            <Button
              variant="primary"
              size="sm"
              rightIcon={<ArrowRight className="h-4 w-4" />}
              onClick={() => navigate(secondaryAction.path)}
            >
              {secondaryAction.label}
            </Button>
          )}
        </div>
      </div>

      <Alert variant="info" title="Navigation Route Prepared — Upcoming Expansion Chunk">
        This route and permission boundary are established as part of Chunk 1.
        Live operational forms, database queries, and workflows for{' '}
        <strong>{title}</strong> will be connected in subsequent expansion chunks
        without modifying existing bookings, payments, or authentication.
      </Alert>

      <Card padding="lg">
        <div className="flex items-start gap-4">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[var(--spotza-mint)]">
            <Layers
              className="h-5 w-5 text-[var(--spotza-emerald)]"
              aria-hidden="true"
            />
          </div>
          <div className="space-y-2">
            <h2 className="text-base font-bold text-[var(--spotza-deep-forest)]">
              Module Boundary Ready
            </h2>
            <p className="text-sm leading-relaxed text-[var(--spotza-text-secondary)]">
              No placeholder tables or mock transactions are rendered here so
              that active pilot workflows remain strictly grounded in verified
              data.
            </p>
            {permissionNote && (
              <p className="text-xs font-medium text-[var(--spotza-secondary-green)]">
                Access Control: {permissionNote}
              </p>
            )}
          </div>
        </div>
      </Card>
    </Container>
  );
}
