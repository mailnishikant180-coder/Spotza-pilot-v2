/**
 * Reserved route base namespaces for SPOTZA interfaces.
 */
export const ROUTE_NAMESPACES = {
  PUBLIC: '/',
  DRIVER: '/driver',
  INDIVIDUAL_OWNER: '/owner',
  BUSINESS_PARTNER: '/partner',
  BUSINESS_ALIAS: '/business',
  ADMIN: '/admin',
} as const;

/**
 * Public marketing website routes (Structure 05).
 */
export const PUBLIC_ROUTES = {
  HOME: '/',
  FIND_PARKING: '/find-parking',
  LIST_YOUR_SPACE: '/list-your-space',
  BUSINESS_PARTNERS: '/business-partners',
  HOW_IT_WORKS: '/how-it-works',
  ABOUT: '/about',
  CONTACT: '/contact',
  FAQ: '/faq',
  PRIVACY: '/privacy',
  TERMS: '/terms',
} as const;

/**
 * Authentication-ready entry routes prepared for Structure 07 integration.
 */
export const AUTH_ROUTES = {
  SIGN_IN: '/auth',
  ROLE_SELECTION: '/role-selection',
  ACCOUNT: '/account',
} as const;

/**
 * Driver interface routes under /driver namespace.
 */
export const DRIVER_ROUTES = {
  HOME: '/driver',
  SEARCH: '/driver/search',
  DETAILS: '/driver/parking/:id',
  BOOKING_PREVIEW: '/driver/parking/:id/preview',
  PAYMENT: '/driver/parking/:id/payment',
  BOOKINGS: '/driver/bookings',
  SAVED: '/driver/saved',
  VEHICLES: '/driver/vehicles',
  PROFILE: '/driver/profile',
  NOTIFICATIONS: '/driver/notifications',
  HELP: '/driver/help',
} as const;

/**
 * Individual Owner interface routes under /owner namespace.
 */
export const OWNER_ROUTES = {
  DASHBOARD: '/owner',
  FACILITIES: '/owner/facilities',
  ADD_FACILITY: '/owner/facilities/new',
  BOOKINGS: '/owner/bookings',
  PRICING: '/owner/pricing',
  EARNINGS: '/owner/earnings',
  COMPLAINTS: '/owner/complaints',
  PROFILE: '/owner/profile',
} as const;

/**
 * Business Partner / Operator interface routes under /partner and /business namespaces.
 */
export const BUSINESS_ROUTES = {
  DASHBOARD: '/partner',
  FACILITIES: '/partner/facilities',
  ADD_FACILITY: '/partner/facilities/new',
  MULTI_FACILITY: '/partner/multi-facility',
  STAFF: '/partner/staff',
  BOOKINGS: '/partner/bookings',
  PRICING: '/partner/pricing',
  EARNINGS: '/partner/earnings',
  COMPLAINTS: '/partner/complaints',
  INTEGRATIONS: '/partner/integrations',
  SISM_BAY_GENERATOR: '/partner/sism/bay-generator',
  PROFILE: '/partner/profile',
  ALIAS_DASHBOARD: '/business',
  ALIAS_FACILITIES: '/business/facilities',
  ALIAS_ADD_FACILITY: '/business/facilities/new',
  ALIAS_MULTI_FACILITY: '/business/multi-facility',
  ALIAS_STAFF: '/business/staff',
  ALIAS_BOOKINGS: '/business/bookings',
  ALIAS_PRICING: '/business/pricing',
  ALIAS_EARNINGS: '/business/earnings',
  ALIAS_COMPLAINTS: '/business/complaints',
  ALIAS_INTEGRATIONS: '/business/integrations',
  ALIAS_SISM_BAY_GENERATOR: '/business/sism/bay-generator',
  ALIAS_PROFILE: '/business/profile',
} as const;

/**
 * Admin Command Centre routes under /admin namespace (Web-only).
 */
export const ADMIN_ROUTES = {
  DASHBOARD: '/admin',
  USERS: '/admin/users',
  FACILITIES: '/admin/facilities',
  BOOKINGS: '/admin/bookings',
  BUSINESS_MODELS: '/admin/business-models',
  EARNINGS: '/admin/earnings',
  CLAIMS: '/admin/claims',
  FEATURES: '/admin/features',
  CONNECT: '/admin/connect',
  ANALYTICS: '/admin/analytics',
  COMPLAINTS: '/admin/complaints',
  IAM: '/admin/iam',
  MONITORING: '/admin/monitoring',
  STORAGE: '/admin/storage',
} as const;

/**
 * Protected notification inbox and preferences routes.
 */
export const NOTIFICATION_ROUTES = {
  INBOX: '/notifications',
  SETTINGS: '/notifications/settings',
} as const;

/**
 * Temporary development verification routes isolated from production public pages.
 */
export const DEV_ROUTES = {
  COMPONENT_SHOWCASE: '/dev/components',
} as const;
