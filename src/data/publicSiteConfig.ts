/**
 * Configurable public website copy, FAQs, contact placeholders, and draft legal notices.
 * Keep details configurable for future legal review and Structure 06/07 backend launch.
 */

export interface FaqItem {
  id: string;
  question: string;
  answer: string;
}

export interface FaqCategory {
  id: 'drivers' | 'owners' | 'business' | 'accounts';
  title: string;
  items: readonly FaqItem[];
}

export const PUBLIC_SITE_CONFIG = {
  contactConfig: {
    supportEmailPlaceholder: 'Configured at launch (Contact form preview only)',
    supportHoursPlaceholder: 'Support hours will be published upon launch',
    officeLocationPlaceholder: 'Registered office details will be added before launch',
  },
  legalDraftMeta: {
    statusLabel: 'Preliminary Draft — Not Legally Approved',
    lastUpdatedPlaceholder: 'Draft prepared for pre-launch review',
    jurisdictionPlaceholder: 'Jurisdiction & legal entity details configurable prior to launch',
  },
} as const;

export const FAQ_CATEGORIES: readonly FaqCategory[] = [
  {
    id: 'drivers',
    title: 'A. Drivers',
    items: [
      {
        id: 'drv-1',
        question: 'How does SPOTZA work?',
        answer:
          'Open SPOTZA, enter your destination or use a one-time GPS location check, compare sample parking options by vehicle compatibility and pricing, and preview your booking duration. Live reservations and payments will connect in upcoming backend structures.',
      },
      {
        id: 'drv-2',
        question: 'How can I find nearby parking?',
        answer:
          'On Find Parking or the Driver Home screen, tap "Use My Current Location" to run a one-time browser geolocation check or type an area manually, then sort demo results by distance.',
      },
      {
        id: 'drv-3',
        question: 'Can I save parking spaces?',
        answer:
          'Yes. Drivers can bookmark parking listings into their Saved Parking list in the driver interface for quick access across sessions.',
      },
      {
        id: 'drv-4',
        question: 'Can I use SPOTZA with different vehicles?',
        answer:
          'Yes. You can add and switch between Two-wheelers, Cars, SUVs, and Commercial vehicles in Vehicle Management and filter parking spaces by vehicle compatibility.',
      },
      {
        id: 'drv-5',
        question: 'How does booking work?',
        answer:
          'In the current interface preview, you can choose your saved vehicle, select a duration (hourly, daily cap, or monthly where applicable), and inspect an estimated total. Live booking confirmation and payment processing are not connected yet.',
      },
    ],
  },
  {
    id: 'owners',
    title: 'B. Individual Owners',
    items: [
      {
        id: 'own-1',
        question: 'How can I list my parking space?',
        answer:
          'Choose "List & Manage Parking" or open the Individual Owner dashboard to preview adding a space with location details, coverage type, and hourly pricing. Live listing verification will connect in Structure 07.',
      },
      {
        id: 'own-2',
        question: 'Can I manage availability?',
        answer:
          'Yes. The Individual Owner workflow is designed for owners to configure when unused spaces are open and pause listings whenever personal use is needed.',
      },
      {
        id: 'own-3',
        question: 'Can I set my own prices?',
        answer:
          'Yes. Owners configure hourly rates and daily caps for their listings directly in the owner workspace. No commission structure or guaranteed income is claimed at this stage.',
      },
      {
        id: 'own-4',
        question: 'How can I monitor utilization?',
        answer:
          'OwnerDashboard groups your listed spaces, sample booking activity, and estimated monthly previews in one view. Live utilization analytics will expand with backend integration.',
      },
    ],
  },
  {
    id: 'business',
    title: 'C. Business Partners',
    items: [
      {
        id: 'biz-1',
        question: 'Can I manage multiple properties?',
        answer:
          'Yes. The Business Partner interface separates commercial operations from personal driver usage and lets partners organize multiple properties under one account.',
      },
      {
        id: 'biz-2',
        question: 'Can I manage multiple parking spaces?',
        answer:
          'Yes. Each managed property tracks bay counts, base rates, and operational onboarding status in BusinessDashboard.',
      },
      {
        id: 'biz-3',
        question: 'Can I monitor occupancy and utilization?',
        answer:
          'Occupancy tracking, centralized booking performance, and utilization analytics are structured in the Business Partner workspace, with live telemetry arriving alongside backend services.',
      },
    ],
  },
  {
    id: 'accounts',
    title: 'D. Accounts and Security',
    items: [
      {
        id: 'acc-1',
        question: 'Can one account have multiple roles?',
        answer:
          'Yes. SPOTZA is architected around one customer account supporting Driver, Individual Owner, and Business Partner roles without creating separate logins.',
      },
      {
        id: 'acc-2',
        question: 'Do returning customers need to log in every time?',
        answer:
          'When authentication is connected in Structure 07, returning customers with a valid active session will skip the sign-in screen and proceed straight to role selection.',
      },
      {
        id: 'acc-3',
        question: 'Can I switch between driver and owner roles?',
        answer:
          'Yes. Use the "Switch Role" control in the Driver, Individual Owner, or Business Partner interfaces to move between enabled roles without signing out.',
      },
      {
        id: 'acc-4',
        question: 'How is my account protected?',
        answer:
          'Real authentication, OTP/password verification, and secure session token handling are scheduled for Structure 07. No passwords or live auth tokens are stored in browser localStorage in this preview.',
      },
    ],
  },
];
