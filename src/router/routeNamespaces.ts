import { ROUTE_NAMESPACES } from '@/src/constants/routes';
import type { RouteNamespaceDefinition } from '@/src/types/routing';

/**
 * Architectural registry of SPOTZA interface namespaces.
 * Prepared for incremental addition of role-specific layouts and pages.
 */
export const ROUTE_NAMESPACE_REGISTRY: readonly RouteNamespaceDefinition[] = [
  {
    namespace: 'public',
    basePath: ROUTE_NAMESPACES.PUBLIC,
    accessLevel: 'public',
    description: 'Public marketplace discovery and verification namespace',
  },
  {
    namespace: 'driver',
    basePath: ROUTE_NAMESPACES.DRIVER,
    accessLevel: 'protected',
    description: 'Driver booking and parking session namespace',
  },
  {
    namespace: 'individual-owner',
    basePath: ROUTE_NAMESPACES.INDIVIDUAL_OWNER,
    accessLevel: 'protected',
    description: 'Individual parking space owner namespace',
  },
  {
    namespace: 'business-partner',
    basePath: ROUTE_NAMESPACES.BUSINESS_PARTNER,
    accessLevel: 'protected',
    description: 'Commercial parking partner operations namespace',
  },
  {
    namespace: 'admin',
    basePath: ROUTE_NAMESPACES.ADMIN,
    accessLevel: 'protected',
    description: 'Platform administration namespace',
  },
] as const;
