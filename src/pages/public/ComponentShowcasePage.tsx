import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  Bell,
  Check,
  FolderOpen,
  Layers,
  Lock,
  Mail,
  Plus,
  Settings,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import {
  Alert,
  Avatar,
  Badge,
  Button,
  Card,
  Checkbox,
  Container,
  Divider,
  EmptyState,
  IconButton,
  Input,
  LoadingState,
  Logo,
  Modal,
  Select,
  Spinner,
  Textarea,
  ToastContainer,
  type SelectOption,
  type ToastData,
  type ToastVariant,
} from '@/src/components';
import { ROUTE_NAMESPACES } from '@/src/constants/routes';

const SAMPLE_OPTIONS: readonly SelectOption[] = [
  { value: 'option-a', label: 'Option Alpha' },
  { value: 'option-b', label: 'Option Beta' },
  { value: 'option-c', label: 'Option Gamma' },
  { value: 'option-disabled', label: 'Unavailable Option', disabled: true },
];

export function ComponentShowcasePage() {
  const navigate = useNavigate();
  const [textValue, setTextValue] = useState('');
  const [passwordValue, setPasswordValue] = useState('spotza-pass-01');
  const [notesValue, setNotesValue] = useState('');
  const [selectedValue, setSelectedValue] = useState('');
  const [isCheckedPrimary, setIsCheckedPrimary] = useState(true);
  const [isCheckedSecondary, setIsCheckedSecondary] = useState(false);
  const [isButtonLoading, setIsButtonLoading] = useState(false);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [interactiveCardClicks, setInteractiveCardClicks] = useState(0);
  const [showDismissibleAlert, setShowDismissibleAlert] = useState(true);
  const [toasts, setToasts] = useState<ToastData[]>([]);

  const triggerToast = (variant: ToastVariant) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const messages: Record<ToastVariant, { title: string; message: string }> = {
      success: {
        title: 'Action Confirmed',
        message: 'Success toast notification verified cleanly.',
      },
      error: {
        title: 'Validation Notice',
        message: 'Error toast notification rendered with accessible alert role.',
      },
      info: {
        title: 'System Update',
        message: 'Information toast notification displayed for UI verification.',
      },
    };

    setToasts((prev) => [
      ...prev,
      {
        id,
        variant,
        title: messages[variant].title,
        message: messages[variant].message,
      },
    ]);
  };

  const dismissToast = (id: string) => {
    setToasts((prev) => prev.filter((item) => item.id !== id));
  };

  const handleToggleLoadingDemo = () => {
    setIsButtonLoading(true);
    window.setTimeout(() => {
      setIsButtonLoading(false);
      triggerToast('success');
    }, 1200);
  };

  return (
    <div className="min-h-screen bg-[var(--spotza-warm-white)] text-[var(--spotza-text-primary)]">
      <header className="border-b border-[var(--spotza-border-subtle)] bg-[var(--spotza-white)]">
        <Container
          maxWidth="xl"
          className="flex flex-wrap items-center justify-between gap-4 py-4"
        >
          <Logo size="md" showTagline />

          <div className="flex items-center gap-3">
            <Badge variant="info">Structure 02 Preview</Badge>
            <Button
              variant="outline"
              size="sm"
              leftIcon={<ArrowLeft className="h-4 w-4" />}
              onClick={() => navigate(ROUTE_NAMESPACES.PUBLIC)}
            >
              Foundation Screen
            </Button>
          </div>
        </Container>
      </header>

      <main className="py-10 sm:py-12">
        <Container maxWidth="xl" className="space-y-10">
          <section className="space-y-2">
            <h1 className="text-3xl font-extrabold tracking-tight text-[var(--spotza-deep-forest)] sm:text-4xl">
              Core UI Component Library
            </h1>
            <p className="max-w-2xl text-base text-[var(--spotza-text-secondary)]">
              Isolated development verification page demonstrating SPOTZA reusable UI,
              common, and feedback primitives.
            </p>
          </section>

          <Divider spacing="none" />

          {/* Buttons & Common Controls */}
          <section aria-labelledby="section-buttons" className="space-y-5">
            <div>
              <h2
                id="section-buttons"
                className="text-xl font-bold text-[var(--spotza-deep-forest)]"
              >
                Buttons, Icon Buttons &amp; Avatars
              </h2>
              <p className="mt-1 text-sm text-[var(--spotza-text-secondary)]">
                Variants, sizes, loading state, disabled state, and brand identity primitives.
              </p>
            </div>

            <div className="grid gap-6 lg:grid-cols-2">
              <Card
                header={
                  <h3 className="text-sm font-bold text-[var(--spotza-deep-forest)]">
                    Button Variants &amp; States
                  </h3>
                }
              >
                <div className="flex flex-wrap items-center gap-3">
                  <Button variant="primary" onClick={() => triggerToast('success')}>
                    Primary
                  </Button>
                  <Button variant="secondary" onClick={() => triggerToast('info')}>
                    Secondary
                  </Button>
                  <Button variant="outline">Outline</Button>
                  <Button variant="ghost">Ghost</Button>
                  <Button
                    variant="danger"
                    leftIcon={<Trash2 className="h-4 w-4" />}
                    onClick={() => triggerToast('error')}
                  >
                    Danger
                  </Button>
                </div>

                <Divider spacing="md" />

                <div className="flex flex-wrap items-center gap-3">
                  <Button size="sm">Small (44px)</Button>
                  <Button size="md" rightIcon={<ArrowRight className="h-4 w-4" />}>
                    Medium (48px)
                  </Button>
                  <Button size="lg" leftIcon={<Plus className="h-4 w-4" />}>
                    Large (52px)
                  </Button>
                </div>

                <Divider spacing="md" />

                <div className="flex flex-wrap items-center gap-3">
                  <Button
                    variant="primary"
                    isLoading={isButtonLoading}
                    loadingText="Processing..."
                    onClick={handleToggleLoadingDemo}
                  >
                    Test Loading State
                  </Button>
                  <Button variant="secondary" disabled>
                    Disabled Button
                  </Button>
                </div>
              </Card>

              <Card
                header={
                  <h3 className="text-sm font-bold text-[var(--spotza-deep-forest)]">
                    Common Primitives (Logo, IconButton, Avatar, Divider)
                  </h3>
                }
              >
                <div className="space-y-6">
                  <div className="flex flex-wrap items-center gap-6">
                    <Logo size="sm" />
                    <Logo size="md" variant="mark" />
                    <div className="rounded-xl bg-[var(--spotza-deep-forest)] px-4 py-2.5">
                      <Logo size="sm" tone="light" />
                    </div>
                  </div>

                  <Divider label="Icon Buttons &amp; Avatars" spacing="sm" />

                  <div className="flex flex-wrap items-center justify-between gap-4">
                    <div className="flex items-center gap-2.5">
                      <IconButton
                        ariaLabel="Notifications"
                        variant="default"
                        icon={<Bell className="h-4 w-4" />}
                        onClick={() => triggerToast('info')}
                      />
                      <IconButton
                        ariaLabel="Filter controls"
                        variant="outline"
                        icon={<SlidersHorizontal className="h-4 w-4" />}
                      />
                      <IconButton
                        ariaLabel="Settings"
                        variant="ghost"
                        icon={<Settings className="h-4 w-4" />}
                      />
                      <IconButton
                        ariaLabel="Confirm"
                        variant="primary"
                        icon={<Check className="h-4 w-4" />}
                      />
                      <IconButton
                        ariaLabel="Disabled action"
                        variant="outline"
                        disabled
                        icon={<Settings className="h-4 w-4" />}
                      />
                    </div>

                    <div className="flex items-center gap-3">
                      <Avatar name="Aarav Mehta" size="sm" />
                      <Avatar name="Maya Lin" size="md" />
                      <Avatar name="Spotza Admin" size="lg" />
                    </div>
                  </div>
                </div>
              </Card>
            </div>
          </section>

          {/* Form Inputs, Textarea, Select, Checkbox */}
          <section aria-labelledby="section-forms" className="space-y-5">
            <div>
              <h2
                id="section-forms"
                className="text-xl font-bold text-[var(--spotza-deep-forest)]"
              >
                Form Controls
              </h2>
              <p className="mt-1 text-sm text-[var(--spotza-text-secondary)]">
                Accessible inputs, password visibility toggle, textarea counter, select, and checkboxes.
              </p>
            </div>

            <Card>
              <div className="grid gap-6 md:grid-cols-2">
                <Input
                  label="Standard Text Input"
                  placeholder="Enter sample value"
                  value={textValue}
                  onChange={(e) => setTextValue(e.target.value)}
                  helperText="Helper text paired via aria-describedby."
                  leftIcon={<Mail className="h-4 w-4" />}
                  required
                />

                <Input
                  label="Password Input"
                  type="password"
                  placeholder="Enter passkey"
                  value={passwordValue}
                  onChange={(e) => setPasswordValue(e.target.value)}
                  helperText="Use the toggle button to inspect or mask input."
                  leftIcon={<Lock className="h-4 w-4" />}
                />

                <Input
                  label="Input Error State"
                  placeholder="Invalid entry"
                  defaultValue="Incorrect format"
                  error="Please enter a valid sample value."
                />

                <Input
                  label="Disabled Input"
                  placeholder="Read-only preview"
                  defaultValue="Disabled field value"
                  disabled
                />

                <Select
                  label="Select Field"
                  placeholder="Choose an option"
                  options={SAMPLE_OPTIONS}
                  value={selectedValue}
                  onChange={(e) => setSelectedValue(e.target.value)}
                  helperText="Native accessible select with custom icon."
                  required
                />

                <Select
                  label="Select Error &amp; Disabled"
                  placeholder="Selection required"
                  options={SAMPLE_OPTIONS}
                  error="An option must be selected."
                />

                <Textarea
                  label="Textarea with Character Limit"
                  placeholder="Type short notes here..."
                  maxLength={140}
                  value={notesValue}
                  onChange={(e) => setNotesValue(e.target.value)}
                  helperText="Supports both controlled and uncontrolled length tracking."
                />

                <div className="space-y-2">
                  <p className="text-sm font-semibold text-[var(--spotza-text-primary)]">
                    Checkboxes
                  </p>
                  <Checkbox
                    label="Enable primary interactive toggle"
                    description="Checked by default with 44px minimum touch target."
                    checked={isCheckedPrimary}
                    onChange={(e) => setIsCheckedPrimary(e.target.checked)}
                  />
                  <Checkbox
                    label="Optional secondary preference"
                    checked={isCheckedSecondary}
                    onChange={(e) => setIsCheckedSecondary(e.target.checked)}
                  />
                  <Checkbox
                    label="Disabled checkbox option"
                    disabled
                    defaultChecked
                  />
                </div>
              </div>
            </Card>
          </section>

          {/* Badges, Cards & Modal */}
          <section aria-labelledby="section-surfaces" className="space-y-5">
            <div>
              <h2
                id="section-surfaces"
                className="text-xl font-bold text-[var(--spotza-deep-forest)]"
              >
                Badges, Cards &amp; Modal
              </h2>
              <p className="mt-1 text-sm text-[var(--spotza-text-secondary)]">
                Semantic badges, standard and interactive cards, and keyboard-accessible modal dialog.
              </p>
            </div>

            <Card>
              <div className="flex flex-wrap items-center gap-3">
                <Badge variant="default">Default</Badge>
                <Badge variant="success">Success</Badge>
                <Badge variant="warning">Warning</Badge>
                <Badge variant="error">Error</Badge>
                <Badge variant="info">Information</Badge>
              </div>
            </Card>

            <div className="grid gap-6 md:grid-cols-2">
              <Card
                header={
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-sm font-bold text-[var(--spotza-deep-forest)]">
                      Standard Card
                    </span>
                    <Badge variant="success">Verified</Badge>
                  </div>
                }
                footer={
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-xs text-[var(--spotza-text-secondary)]">
                      Optional footer slot
                    </span>
                    <Button
                      variant="primary"
                      size="sm"
                      onClick={() => setIsModalOpen(true)}
                    >
                      Open Modal
                    </Button>
                  </div>
                }
              >
                <p className="text-sm leading-relaxed text-[var(--spotza-text-secondary)]">
                  Standard container with 16px rounded corners, consistent padding, and
                  optional header and footer sections.
                </p>
              </Card>

              <Card
                interactive
                onClick={() => setInteractiveCardClicks((count) => count + 1)}
                header={
                  <div className="flex items-center justify-between gap-3">
                    <span className="inline-flex items-center gap-2 text-sm font-bold text-[var(--spotza-deep-forest)]">
                      <Layers className="h-4 w-4 text-[var(--spotza-emerald)]" />
                      Interactive Card
                    </span>
                    <Badge variant="info">
                      Clicks: {interactiveCardClicks}
                    </Badge>
                  </div>
                }
              >
                <p className="text-sm leading-relaxed text-[var(--spotza-text-secondary)]">
                  Click or press Enter / Space while focused to verify interactive hover,
                  focus-ring, and keyboard activation behaviour.
                </p>
              </Card>
            </div>
          </section>

          {/* Feedback Components */}
          <section aria-labelledby="section-feedback" className="space-y-5">
            <div>
              <h2
                id="section-feedback"
                className="text-xl font-bold text-[var(--spotza-deep-forest)]"
              >
                Feedback: Alerts, Toasts, Loading &amp; Empty States
              </h2>
              <p className="mt-1 text-sm text-[var(--spotza-text-secondary)]">
                Non-color-only semantic alerts, dismissible toast triggers, loading indicators, and empty-state views.
              </p>
            </div>

            <div className="grid gap-4 md:grid-cols-2">
              <Alert variant="success" title="Success Alert">
                Operation completed using official SPOTZA Mint and Deep Forest tokens.
              </Alert>
              <Alert variant="warning" title="Warning Alert">
                Review configuration details before continuing to the next step.
              </Alert>
              <Alert variant="error" title="Error Alert">
                Something requires attention before this form can be submitted.
              </Alert>
              {showDismissibleAlert ? (
                <Alert
                  variant="info"
                  title="Dismissible Information Alert"
                  onDismiss={() => setShowDismissibleAlert(false)}
                >
                  Click the close button to verify dismissible alert behaviour.
                </Alert>
              ) : (
                <Card padding="sm" className="flex items-center justify-between">
                  <span className="text-xs text-[var(--spotza-text-secondary)]">
                    Alert dismissed.
                  </span>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setShowDismissibleAlert(true)}
                  >
                    Restore Alert
                  </Button>
                </Card>
              )}
            </div>

            <Card
              header={
                <h3 className="text-sm font-bold text-[var(--spotza-deep-forest)]">
                  Toast Notification Triggers
                </h3>
              }
            >
              <div className="flex flex-wrap items-center gap-3">
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => triggerToast('success')}
                >
                  Trigger Success Toast
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => triggerToast('info')}
                >
                  Trigger Info Toast
                </Button>
                <Button
                  variant="danger"
                  size="sm"
                  onClick={() => triggerToast('error')}
                >
                  Trigger Error Toast
                </Button>
              </div>
            </Card>

            <div className="grid gap-6 md:grid-cols-2">
              <div className="space-y-4">
                <Card
                  header={
                    <h3 className="text-sm font-bold text-[var(--spotza-deep-forest)]">
                      Spinner Sizes
                    </h3>
                  }
                >
                  <div className="flex items-center gap-6">
                    <Spinner size="sm" label="Small loading spinner" />
                    <Spinner size="md" label="Medium loading spinner" />
                    <Spinner size="lg" label="Large loading spinner" />
                  </div>
                </Card>

                <LoadingState
                  label="Loading component preview"
                  description="Reusable loading presentation with accessible status semantics."
                />
              </div>

              <EmptyState
                icon={<FolderOpen className="h-5 w-5" />}
                title="No items available"
                description="Reusable empty-state presentation supporting an optional icon, clear title, description, and action button."
                action={
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => triggerToast('info')}
                  >
                    Trigger Sample Action
                  </Button>
                }
              />
            </div>
          </section>
        </Container>
      </main>

      <Modal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        title="Accessible Modal Dialog"
        description="Press Escape, click the overlay, or use the close button to dismiss."
        footer={
          <>
            <Button variant="ghost" size="sm" onClick={() => setIsModalOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={() => {
                setIsModalOpen(false);
                triggerToast('success');
              }}
            >
              Confirm Action
            </Button>
          </>
        }
      >
        <p>
          This dialog uses <code>role=&quot;dialog&quot;</code>,{' '}
          <code>aria-modal=&quot;true&quot;</code>, focus restoration on close, body scroll
          locking, and SPOTZA&apos;s 22px modal corner radius.
        </p>
      </Modal>

      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}
