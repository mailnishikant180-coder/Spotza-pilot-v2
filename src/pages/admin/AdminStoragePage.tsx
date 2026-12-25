import { useEffect, useState } from 'react';
import { HardDrive, Lock, RefreshCcw } from 'lucide-react';
import { Badge, Button, Card, Container } from '@/src/components';
import {
  infrastructureService,
  type InfrastructureSnapshot,
} from '@/src/services';

export function AdminStoragePage() {
  const [snapshot, setSnapshot] = useState<InfrastructureSnapshot | null>(null);
  const [loading, setLoading] = useState(false);

  const loadStorage = async () => {
    setLoading(true);
    const res = await infrastructureService.getInfrastructureSnapshot();
    setLoading(false);
    if (res.ok) setSnapshot(res.data);
  };

  useEffect(() => {
    void loadStorage();
  }, []);

  const storage = snapshot?.storageSummary;

  return (
    <Container maxWidth="xl" className="space-y-6 py-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Badge variant="success">Storage Governance</Badge>
          <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-[var(--spotza-deep-forest)]">
            Facility Photo &amp; Complaint Evidence Storage
          </h1>
          <p className="mt-1 text-sm text-[var(--spotza-text-secondary)]">
            Inspect active storage buckets, scoped admin RLS policies, and persisted
            media object references.
          </p>
        </div>

        <Button
          variant="outline"
          size="sm"
          isLoading={loading}
          leftIcon={<RefreshCcw className="h-4 w-4" />}
          onClick={() => void loadStorage()}
        >
          Refresh Counts
        </Button>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <Card padding="md">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[var(--spotza-text-secondary)]">
              Parking Facility Photos
            </span>
            <HardDrive className="h-4 w-4 text-[var(--spotza-emerald)]" />
          </div>
          <p className="mt-2 text-2xl font-extrabold text-[var(--spotza-deep-forest)]">
            {storage?.dataAccuracy === 'actual' ? storage.listingImagesCount : 'Unavailable'}
          </p>
          <p className="mt-1 text-xs text-[var(--spotza-text-secondary)]">
            Source: <code>parking_images</code> ({storage?.dataAccuracy ?? 'unavailable'})
          </p>
        </Card>

        <Card padding="md">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[var(--spotza-text-secondary)]">
              Private Evidence Attachments
            </span>
            <Lock className="h-4 w-4 text-[var(--spotza-emerald)]" />
          </div>
          <p className="mt-2 text-2xl font-extrabold text-[var(--spotza-deep-forest)]">
            {storage?.dataAccuracy === 'actual'
              ? storage.complaintEvidenceRefsCount
              : 'Unavailable'}
          </p>
          <p className="mt-1 text-xs text-[var(--spotza-text-secondary)]">
            Protected via private bucket RLS &amp; scoped admin checks.
          </p>
        </Card>

        <Card padding="md">
          <span className="text-xs font-semibold text-[var(--spotza-text-secondary)]">
            Configured Buckets
          </span>
          <p className="mt-2 text-2xl font-extrabold text-[var(--spotza-deep-forest)]">
            {storage?.buckets.length ?? 2}
          </p>
          <p className="mt-1 text-xs text-[var(--spotza-text-secondary)]">
            Migration 0019 removed flat admin bypasses on storage.objects.
          </p>
        </Card>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        {(storage?.buckets ?? []).map((b) => (
          <Card
            key={b.bucketId}
            header={
              <div className="flex items-center justify-between">
                <h2 className="font-mono text-sm font-bold text-[var(--spotza-deep-forest)]">
                  {b.bucketId}
                </h2>
                <Badge
                  variant={
                    b.visibility === 'private_signed_url_rls' ? 'success' : 'info'
                  }
                  showIcon={false}
                >
                  {b.visibility}
                </Badge>
              </div>
            }
          >
            <p className="text-xs text-[var(--spotza-text-secondary)]">{b.purpose}</p>
          </Card>
        ))}
      </div>
    </Container>
  );
}
