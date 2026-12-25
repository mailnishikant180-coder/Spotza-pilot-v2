import { Link } from 'react-router-dom';
import { Container, Divider, Logo } from '@/src/components';
import { BRAND } from '@/src/constants/brand';
import { PUBLIC_ROUTES } from '@/src/constants/routes';

const FOOTER_COLUMNS = [
  {
    title: 'Explore',
    links: [
      { label: 'Find Parking', to: PUBLIC_ROUTES.FIND_PARKING },
      { label: 'How It Works', to: PUBLIC_ROUTES.HOW_IT_WORKS },
    ],
  },
  {
    title: 'For Owners',
    links: [
      { label: 'List Your Space', to: PUBLIC_ROUTES.LIST_YOUR_SPACE },
      { label: 'Owner Benefits', to: `${PUBLIC_ROUTES.LIST_YOUR_SPACE}#owner-benefits` },
    ],
  },
  {
    title: 'For Businesses',
    links: [
      { label: 'Business Partners', to: PUBLIC_ROUTES.BUSINESS_PARTNERS },
      {
        label: 'Property Management',
        to: `${PUBLIC_ROUTES.BUSINESS_PARTNERS}#property-management`,
      },
    ],
  },
  {
    title: 'Company',
    links: [
      { label: 'About Us', to: PUBLIC_ROUTES.ABOUT },
      { label: 'Contact', to: PUBLIC_ROUTES.CONTACT },
      { label: 'FAQ', to: PUBLIC_ROUTES.FAQ },
    ],
  },
  {
    title: 'Legal',
    links: [
      { label: 'Privacy Policy', to: PUBLIC_ROUTES.PRIVACY },
      { label: 'Terms & Conditions', to: PUBLIC_ROUTES.TERMS },
    ],
  },
] as const;

export function PublicFooter() {
  return (
    <footer className="border-t border-[var(--spotza-border-subtle)] bg-[var(--spotza-white)] py-12 text-[var(--spotza-text-primary)]">
      <Container maxWidth="xl" className="space-y-10">
        <div className="grid gap-10 lg:grid-cols-12">
          <div className="space-y-3 lg:col-span-4">
            <Link
              to={PUBLIC_ROUTES.HOME}
              className="inline-flex items-center rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--spotza-emerald)]"
              aria-label="SPOTZA Home"
            >
              <Logo size="sm" />
            </Link>
            <p className="text-sm font-semibold text-[var(--spotza-secondary-green)]">
              {BRAND.tagline}
            </p>
            <p className="max-w-xs text-xs leading-relaxed text-[var(--spotza-text-secondary)]">
              Smart parking marketplace connecting drivers, individual space
              owners, and commercial property partners on one platform.
            </p>
          </div>

          <div className="grid grid-cols-2 gap-8 sm:grid-cols-3 lg:col-span-8 lg:grid-cols-5">
            {FOOTER_COLUMNS.map((column) => (
              <div key={column.title} className="space-y-3">
                <h2 className="text-xs font-bold tracking-wide text-[var(--spotza-deep-forest)]">
                  {column.title}
                </h2>
                <ul className="space-y-2 text-sm text-[var(--spotza-text-secondary)]">
                  {column.links.map((link) => (
                    <li key={link.label}>
                      <Link
                        to={link.to}
                        className="transition-colors hover:text-[var(--spotza-deep-forest)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--spotza-emerald)] rounded"
                      >
                        {link.label}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>

        <Divider spacing="none" />

        <div className="flex flex-col gap-2 text-xs text-[var(--spotza-text-secondary)] sm:flex-row sm:items-center sm:justify-between">
          <p>
            {BRAND.name} · {BRAND.tagline}
          </p>
          <p>
            Pre-launch platform preview · Live bookings, payments, and support
            channels connect in upcoming structures.
          </p>
        </div>
      </Container>
    </footer>
  );
}
