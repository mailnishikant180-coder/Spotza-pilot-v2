import { AUTH_ROUTES } from '@/src/constants/routes';

/**
 * Validates post-authentication redirect paths so only safe, same-origin
 * relative application routes (starting with a single `/`) are permitted.
 */
export function sanitizeInternalRedirectPath(
  rawPath: unknown,
  fallback: string = AUTH_ROUTES.ROLE_SELECTION
): string {
  if (typeof rawPath !== 'string') {
    return fallback;
  }

  const trimmed = rawPath.trim();
  if (!trimmed.startsWith('/') || trimmed.startsWith('//') || trimmed.startsWith('/\\')) {
    return fallback;
  }

  // Reject control characters or backslash obfuscation
  if (/[\u0000-\u001F\u007F\\]/.test(trimmed)) {
    return fallback;
  }

  return trimmed;
}
