import { Alert, Badge, Card, Container } from '@/src/components';
import { PUBLIC_SITE_CONFIG } from '@/src/data/publicSiteConfig';
import { useDocumentMeta } from '@/src/hooks/useDocumentMeta';

const TERMS_SECTIONS = [
  {
    title: '1. User & Driver Responsibilities (Draft)',
    body: 'Drivers using SPOTZA will be expected to provide accurate vehicle categories, respect posted parking access windows, and follow on-site signage and safety rules at listed parking locations.',
  },
  {
    title: '2. Individual Owner Responsibilities (Draft)',
    body: 'Individual Owners listing spaces will be responsible for ensuring they have legal authority to share the bay, providing accurate address and clearance information, and keeping availability schedules current.',
  },
  {
    title: '3. Business Partner Responsibilities (Draft)',
    body: 'Business Partners managing commercial properties or multi-bay facilities will maintain accurate capacity counts, operating hours, and facility disclosures across their managed properties.',
  },
  {
    title: '4. Cancellation and Refund Policy Placeholders (Draft)',
    body: 'Cancellation windows, grace periods, and refund eligibility rules will be defined and published alongside live booking and payment integration in future platform structures. No real payments or refunds are processed in the current preview.',
  },
  {
    title: '5. Platform Limitations (Draft)',
    body: 'This preview interface demonstrates SPOTZA workflows using sample data and placeholder account states. Live reservation availability, identity verification, payment settlement, and physical facility access are not yet connected.',
  },
] as const;

export function TermsPage() {
  useDocumentMeta({
    title: 'Terms & Conditions (Preliminary Draft) — SPOTZA',
    description:
      'Preliminary draft terms and conditions outline for SPOTZA covering driver, owner, and business partner responsibilities.',
  });

  return (
    <div className="py-12 sm:py-16">
      <Container maxWidth="md" className="space-y-8">
        <header className="space-y-3">
          <Badge variant="warning">
            {PUBLIC_SITE_CONFIG.legalDraftMeta.statusLabel}
          </Badge>
          <h1 className="text-3xl font-extrabold tracking-tight text-[var(--spotza-deep-forest)] sm:text-4xl">
            Terms &amp; Conditions (Draft)
          </h1>
          <p className="text-xs text-[var(--spotza-text-secondary)]">
            {PUBLIC_SITE_CONFIG.legalDraftMeta.lastUpdatedPlaceholder} ·{' '}
            {PUBLIC_SITE_CONFIG.legalDraftMeta.jurisdictionPlaceholder}
          </p>
        </header>

        <Alert variant="warning" title="Preliminary Legal Draft Only">
          These Terms &amp; Conditions are placeholder pre-launch drafts and
          have not been reviewed or approved by legal counsel. Final terms will
          be configured prior to live launch.
        </Alert>

        <div className="space-y-5">
          {TERMS_SECTIONS.map((section) => (
            <Card key={section.title} padding="md">
              <h2 className="text-base font-bold text-[var(--spotza-deep-forest)]">
                {section.title}
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-[var(--spotza-text-secondary)]">
                {section.body}
              </p>
            </Card>
          ))}
        </div>
      </Container>
    </div>
  );
}
