import { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { Button, Card, Container } from '@/src/components';
import { PUBLIC_ROUTES } from '@/src/constants/routes';
import { FAQ_CATEGORIES, type FaqCategory } from '@/src/data/publicSiteConfig';
import { useDocumentMeta } from '@/src/hooks/useDocumentMeta';
import { cn } from '@/src/utils/cn';

type CategoryFilter = 'all' | FaqCategory['id'];

export function FAQPage() {
  useDocumentMeta({
    title: 'FAQ — Frequently Asked Questions | SPOTZA',
    description:
      'Answers to common questions for SPOTZA drivers, individual parking owners, commercial partners, and multi-role account users.',
  });

  const navigate = useNavigate();
  const [selectedCategory, setSelectedCategory] =
    useState<CategoryFilter>('all');
  const [openIds, setOpenIds] = useState<Record<string, boolean>>({
    'drv-1': true,
    'own-1': true,
    'biz-1': true,
    'acc-1': true,
  });

  const visibleCategories =
    selectedCategory === 'all'
      ? FAQ_CATEGORIES
      : FAQ_CATEGORIES.filter((cat) => cat.id === selectedCategory);

  const toggleItem = (id: string) => {
    setOpenIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  return (
    <div className="py-12 sm:py-16">
      <Container maxWidth="lg" className="space-y-10">
        <header className="space-y-3">
          <p className="text-xs font-bold tracking-wide text-[var(--spotza-secondary-green)]">
            Help Center Preview
          </p>
          <h1 className="text-3xl font-extrabold tracking-tight text-[var(--spotza-deep-forest)] sm:text-4xl">
            Frequently Asked Questions
          </h1>
          <p className="max-w-2xl text-sm leading-relaxed text-[var(--spotza-text-secondary)] sm:text-base">
            Organized guidance for Drivers, Individual Owners, Business
            Partners, and SPOTZA multi-role accounts.
          </p>
        </header>

        <div
          role="tablist"
          aria-label="Filter FAQ categories"
          className="flex flex-wrap gap-1 rounded-xl border border-[var(--spotza-border-subtle)] bg-[var(--spotza-white)] p-1"
        >
          {(
            [
              { id: 'all', label: 'All Categories' },
              { id: 'drivers', label: 'Drivers' },
              { id: 'owners', label: 'Individual Owners' },
              { id: 'business', label: 'Business Partners' },
              { id: 'accounts', label: 'Accounts & Security' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={selectedCategory === tab.id}
              onClick={() => setSelectedCategory(tab.id)}
              className={cn(
                'min-h-[40px] whitespace-nowrap rounded-lg px-3.5 text-xs font-semibold transition-colors sm:text-sm',
                selectedCategory === tab.id
                  ? 'bg-[var(--spotza-deep-forest)] text-[var(--spotza-white)]'
                  : 'text-[var(--spotza-text-secondary)] hover:text-[var(--spotza-deep-forest)]'
              )}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="space-y-8">
          {visibleCategories.map((category) => (
            <section
              key={category.id}
              aria-labelledby={`faq-cat-${category.id}`}
              className="space-y-4"
            >
              <h2
                id={`faq-cat-${category.id}`}
                className="text-xl font-extrabold text-[var(--spotza-deep-forest)]"
              >
                {category.title}
              </h2>

              <div className="space-y-3">
                {category.items.map((item) => {
                  const isOpen = Boolean(openIds[item.id]);
                  return (
                    <Card key={item.id} padding="none">
                      <button
                        type="button"
                        aria-expanded={isOpen}
                        aria-controls={`faq-answer-${item.id}`}
                        onClick={() => toggleItem(item.id)}
                        className="flex min-h-[56px] w-full items-center justify-between gap-4 px-5 py-4 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--spotza-emerald)] rounded-2xl"
                      >
                        <span className="text-sm font-bold text-[var(--spotza-deep-forest)] sm:text-base">
                          {item.question}
                        </span>
                        <ChevronDown
                          aria-hidden="true"
                          className={cn(
                            'h-4 w-4 shrink-0 text-[var(--spotza-secondary-green)] transition-transform duration-150',
                            isOpen && 'rotate-180'
                          )}
                        />
                      </button>

                      {isOpen && (
                        <div
                          id={`faq-answer-${item.id}`}
                          className="border-t border-[var(--spotza-border-subtle)] px-5 py-4 text-sm leading-relaxed text-[var(--spotza-text-secondary)]"
                        >
                          {item.answer}
                        </div>
                      )}
                    </Card>
                  );
                })}
              </div>
            </section>
          ))}
        </div>

        <div className="flex flex-col items-start justify-between gap-4 rounded-2xl border border-[var(--spotza-border-subtle)] bg-[var(--spotza-white)] p-6 sm:flex-row sm:items-center">
          <div>
            <h2 className="text-base font-bold text-[var(--spotza-deep-forest)]">
              Still exploring SPOTZA?
            </h2>
            <p className="text-xs text-[var(--spotza-text-secondary)] sm:text-sm">
              Visit our contact preview page or walk through each role journey.
            </p>
          </div>
          <div className="flex flex-wrap gap-2.5">
            <Button
              variant="outline"
              size="sm"
              onClick={() => navigate(PUBLIC_ROUTES.HOW_IT_WORKS)}
            >
              How It Works
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={() => navigate(PUBLIC_ROUTES.CONTACT)}
            >
              Contact Preview
            </Button>
          </div>
        </div>
      </Container>
    </div>
  );
}
