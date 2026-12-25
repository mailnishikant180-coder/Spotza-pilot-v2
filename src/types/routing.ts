export type UserRoleNamespace =
  | 'public'
  | 'driver'
  | 'individual-owner'
  | 'business-partner'
  | 'admin';

export type RouteAccessLevel = 'public' | 'protected';

export interface RouteNamespaceDefinition {
  namespace: UserRoleNamespace;
  basePath: string;
  accessLevel: RouteAccessLevel;
  description: string;
}
