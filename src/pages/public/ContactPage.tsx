import { useState, type FormEvent } from 'react';
import { CheckCircle2, Info } from 'lucide-react';
import {
  Alert,
  Button,
  Card,
  Container,
  Input,
  Textarea,
} from '@/src/components';
import { PUBLIC_SITE_CONFIG } from '@/src/data/publicSiteConfig';
import { useDocumentMeta } from '@/src/hooks/useDocumentMeta';

interface ContactFormState {
  name: string;
  email: string;
  subject: string;
  message: string;
}

type ContactErrors = Partial<Record<keyof ContactFormState, string>>;

const INITIAL_CONTACT: ContactFormState = {
  name: '',
  email: '',
  subject: '',
  message: '',
};

export function ContactPage() {
  useDocumentMeta({
    title: 'Contact — SPOTZA',
    description:
      'Preview the SPOTZA contact form with local input validation. Live support channels will be configured at launch.',
  });

  const [form, setForm] = useState<ContactFormState>(INITIAL_CONTACT);
  const [errors, setErrors] = useState<ContactErrors>({});
  const [submittedName, setSubmittedName] = useState<string | null>(null);

  const validate = (): boolean => {
    const next: ContactErrors = {};
    if (!form.name.trim()) {
      next.name = 'Please enter your name.';
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) {
      next.email = 'Please enter a valid email address.';
    }
    if (!form.subject.trim()) {
      next.subject = 'Please enter a subject.';
    }
    if (form.message.trim().length < 10) {
      next.message = 'Please enter at least 10 characters in your message.';
    }
    setErrors(next);
    return Object.keys(next).length === 0;
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!validate()) return;
    setSubmittedName(form.name.trim());
    setForm(INITIAL_CONTACT);
    setErrors({});
  };

  return (
    <div className="py-12 sm:py-16">
      <Container maxWidth="lg" className="space-y-10">
        <header className="space-y-3">
          <p className="text-xs font-bold tracking-wide text-[var(--spotza-secondary-green)]">
            Configurable Launch Support
          </p>
          <h1 className="text-3xl font-extrabold tracking-tight text-[var(--spotza-deep-forest)] sm:text-4xl">
            Contact SPOTZA
          </h1>
          <p className="max-w-2xl text-sm leading-relaxed text-[var(--spotza-text-secondary)] sm:text-base">
            Test the contact intake layout and form validation below. Live
            support ticketing and official contact channels will be configured
            when SPOTZA launches.
          </p>
        </header>

        <Alert variant="warning" title="Demo Contact Form Notice">
          Form submissions validate locally and show a demo confirmation only.
          Messages are not sent to a live support team in Structure 05.
        </Alert>

        <div className="grid gap-8 lg:grid-cols-12">
          <div className="space-y-4 lg:col-span-5">
            <Card
              padding="md"
              header={
                <div className="flex items-center gap-2">
                  <Info className="h-4 w-4 text-[var(--spotza-emerald)]" />
                  <h2 className="text-base font-bold text-[var(--spotza-deep-forest)]">
                    Launch Contact Configuration
                  </h2>
                </div>
              }
            >
              <dl className="space-y-4 text-sm">
                <div>
                  <dt className="text-xs font-bold text-[var(--spotza-text-secondary)]">
                    Support Email
                  </dt>
                  <dd className="mt-0.5 text-[var(--spotza-text-primary)]">
                    {PUBLIC_SITE_CONFIG.contactConfig.supportEmailPlaceholder}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs font-bold text-[var(--spotza-text-secondary)]">
                    Support Hours
                  </dt>
                  <dd className="mt-0.5 text-[var(--spotza-text-primary)]">
                    {PUBLIC_SITE_CONFIG.contactConfig.supportHoursPlaceholder}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs font-bold text-[var(--spotza-text-secondary)]">
                    Office Details
                  </dt>
                  <dd className="mt-0.5 text-[var(--spotza-text-primary)]">
                    {PUBLIC_SITE_CONFIG.contactConfig.officeLocationPlaceholder}
                  </dd>
                </div>
              </dl>
            </Card>
          </div>

          <div className="lg:col-span-7">
            <Card padding="lg">
              {submittedName ? (
                <div className="space-y-4 py-4">
                  <div className="flex items-center gap-3 text-[var(--spotza-deep-forest)]">
                    <CheckCircle2 className="h-6 w-6 shrink-0 text-[var(--spotza-emerald)]" />
                    <h2 className="text-lg font-extrabold">
                      Demo Confirmation — Thank You, {submittedName}
                    </h2>
                  </div>
                  <p className="text-sm leading-relaxed text-[var(--spotza-text-secondary)]">
                    Your contact fields passed local validation. No message was
                    transmitted to a live support inbox because backend support
                    integration is scheduled for a future phase.
                  </p>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setSubmittedName(null)}
                  >
                    Reset Demo Form
                  </Button>
                </div>
              ) : (
                <form onSubmit={handleSubmit} noValidate className="space-y-4">
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Input
                      label="Name"
                      placeholder="Your full name"
                      value={form.name}
                      error={errors.name}
                      onChange={(e) =>
                        setForm((prev) => ({ ...prev, name: e.target.value }))
                      }
                      required
                    />
                    <Input
                      label="Email"
                      type="email"
                      placeholder="you@example.com"
                      value={form.email}
                      error={errors.email}
                      onChange={(e) =>
                        setForm((prev) => ({ ...prev, email: e.target.value }))
                      }
                      required
                    />
                  </div>

                  <Input
                    label="Subject"
                    placeholder="Question about finding or listing parking"
                    value={form.subject}
                    error={errors.subject}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, subject: e.target.value }))
                    }
                    required
                  />

                  <Textarea
                    label="Message"
                    placeholder="Write your message (minimum 10 characters)..."
                    value={form.message}
                    error={errors.message}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, message: e.target.value }))
                    }
                    required
                  />

                  <Button type="submit" variant="primary" size="lg" fullWidth>
                    Send Demo Message
                  </Button>
                </form>
              )}
            </Card>
          </div>
        </div>
      </Container>
    </div>
  );
}
