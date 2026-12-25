import { Alert, Badge, Card, Container } from '@/src/components';
import { PUBLIC_SITE_CONFIG } from '@/src/data/publicSiteConfig';
import { useDocumentMeta } from '@/src/hooks/useDocumentMeta';

const PRIVACY_SECTIONS = [
  {
    title: '1. Account Information (Draft)',
    body: 'When account registration connects in Structure 07, SPOTZA plans to store core account identifiers (such as an immutable account ID and enabled role permissions) to support Driver, Individual Owner, and Business Partner access under one login.',
  },
  {
    title: '2. Contact Information (Draft)',
    body: 'Contact details such as email addresses or mobile numbers provided during future sign-up, partnership enquiries, or support requests will be used strictly for account authentication, booking notices, and configurable customer support.',
  },
  {
    title: '3. Location Permissions (Draft)',
    body: 'Location access is requested only when a driver explicitly selects "Use My Current Location." SPOTZA uses one-time browser geolocation capture by default, does not track drivers continuously in the background, and allows manual location entry at any time.',
  },
  {
    title: '4. Parking Listing Information (Draft)',
    body: 'Information entered by Individual Owners and Business Partners—such as parking address, bay capacity, coverage type, facilities, and pricing—is prepared to be displayed to drivers once marketplace listings go live.',
  },
  {
    title: '5. Booking Information (Draft)',
    body: 'When live booking services connect in upcoming structures, reservation timestamps, vehicle categories, and estimated totals will be recorded to coordinate parking access between drivers and space hosts.',
  },
  {
    title: '6. Data Usage & Pre-Launch Notice (Draft)',
    body: 'No real personal data persistence, payment processing, or third-party data sharing is active in this frontend preview. This document must undergo professional legal review and jurisdiction configuration before public launch.',
  },
] as const;

export function PrivacyPolicyPage() {
  useDocumentMeta({
    title: 'Privacy Policy (Preliminary Draft) — SPOTZA',
    description:
      'Preliminary draft privacy policy outline for SPOTZA covering account, contact, location, listing, and booking information.',
  });

  return (
    <div className="py-12 sm:py-16">
      <Container maxWidth="md" className="space-y-8">
        <header className="space-y-3">
          <Badge variant="warning">
            {PUBLIC_SITE_CONFIG.legalDraftMeta.statusLabel}
          </Badge>
          <h1 className="text-3xl font-extrabold tracking-tight text-[var(--spotza-deep-forest)] sm:text-4xl">
            Privacy Policy (Draft)
          </h1>
          <p className="text-xs text-[var(--spotza-text-secondary)]">
            {PUBLIC_SITE_CONFIG.legalDraftMeta.lastUpdatedPlaceholder} ·{' '}
            {PUBLIC_SITE_CONFIG.legalDraftMeta.jurisdictionPlaceholder}
          </p>
        </header>

        <Alert variant="warning" title="Preliminary Legal Draft Only">
          This page is a pre-launch structural draft for SPOTZA and is not a
          legally approved policy. Legal counsel must review and finalize all
          terms, retention schedules, and regulatory disclosures before live
          launch.
        </Alert>

        <div className="space-y-5">
          {PRIVACY_SECTIONS.map((section) => (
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
