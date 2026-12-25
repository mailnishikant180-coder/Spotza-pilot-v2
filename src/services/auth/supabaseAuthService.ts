import type { AuthChangeEvent, Session, User } from '@supabase/supabase-js';
import {
  createValidationError,
  failResult,
  okResult,
  resolveConfiguredClient,
  type ServiceResult,
} from '../supabase/serviceUtils';

export interface EmailRegistrationInput {
  fullName: string;
  email: string;
  password: string;
  phone?: string;
  acceptedTerms: boolean;
}

export interface EmailPasswordLoginInput {
  email: string;
  password: string;
}

export interface EmailOtpRequestInput {
  email: string;
  shouldCreateUser?: boolean;
}

export interface PhoneOtpRequestInput {
  phone: string;
  fullName?: string;
  mode: 'sign-in' | 'sign-up';
  acceptedTerms?: boolean;
}

export interface VerifyPhoneOtpInput {
  phone: string;
  token: string;
}

export interface VerifyEmailOtpInput {
  email: string;
  token: string;
}

export interface AuthSessionResult {
  session: Session | null;
  user: User | null;
  requiresVerification: boolean;
}

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const E164_PHONE_REGEX = /^\+[1-9]\d{7,14}$/;
const OTP_CODE_REGEX = /^\d{4,8}$/;

function getRedirectUrl(query?: string): string | undefined {
  if (typeof window === 'undefined') return undefined;
  const base = `${window.location.origin}/auth`;
  return query ? `${base}?${query}` : base;
}

function mapAuthErrorMessage(rawMessage: string): string {
  const lower = rawMessage.toLowerCase();
  if (lower.includes('invalid login credentials')) {
    return 'Incorrect email or password. Please check your credentials and try again.';
  }
  if (lower.includes('email not confirmed')) {
    return 'Please verify your email address using the confirmation link or code before signing in.';
  }
  if (lower.includes('user already registered')) {
    return 'An account with this email or phone number already exists. Try signing in instead.';
  }
  if (
    lower.includes('sms') ||
    lower.includes('phone provider') ||
    lower.includes('twilio')
  ) {
    return 'Phone SMS OTP requires a configured SMS provider in Supabase Auth. Please configure your SMS provider before testing phone OTP.';
  }
  if (lower.includes('rate limit') || lower.includes('too many requests')) {
    return 'Too many verification attempts. Please wait before requesting another code.';
  }
  if (
    lower.includes('invalid api key') ||
    lower.includes('unauthorized_invalid_api_key')
  ) {
    return 'Supabase rejected the configured API key (Invalid API key). Update VITE_SUPABASE_ANON_KEY or VITE_SUPABASE_PUBLISHABLE_KEY in .env.local with the active Publishable / anon key from Supabase Dashboard → Project Settings → API (or remove the Supabase env vars to preview in Demo Mode), then restart the dev server.';
  }
  return rawMessage;
}

/**
 * Restores the active Supabase session using SDK persistence and verifies
 * the user token against Supabase Auth so expired/revoked sessions are caught.
 */
export async function restoreSupabaseAuthSession(): Promise<
  ServiceResult<{
    session: Session | null;
    user: User | null;
    isExpired: boolean;
  }>
> {
  const resolved = resolveConfiguredClient<{
    session: Session | null;
    user: User | null;
    isExpired: boolean;
  }>();
  if (!resolved.ready) return resolved.failure;

  const { data: sessionData, error: sessionError } =
    await resolved.client.auth.getSession();

  if (sessionError) {
    return failResult(
      'AUTHENTICATION_REQUIRED',
      mapAuthErrorMessage(sessionError.message),
      'supabase'
    );
  }

  if (!sessionData.session) {
    return okResult({ session: null, user: null, isExpired: false });
  }

  const { data: userData, error: userError } =
    await resolved.client.auth.getUser();

  if (userError || !userData.user) {
    // Session token expired or invalidated on server; sign out SDK cache cleanly.
    await resolved.client.auth.signOut();
    return okResult({ session: null, user: null, isExpired: true });
  }

  return okResult({
    session: sessionData.session,
    user: userData.user,
    isExpired: false,
  });
}

export function subscribeToSupabaseAuthChanges(
  handler: (event: AuthChangeEvent, session: Session | null) => void
): (() => void) | null {
  const resolved = resolveConfiguredClient<null>();
  if (!resolved.ready) return null;

  const { data } = resolved.client.auth.onAuthStateChange((event, session) => {
    handler(event, session);
  });

  return () => {
    data.subscription.unsubscribe();
  };
}

export async function signUpWithEmailPassword(
  input: EmailRegistrationInput
): Promise<ServiceResult<AuthSessionResult>> {
  const fullName = input.fullName.trim();
  const email = input.email.trim().toLowerCase();
  const phone = input.phone?.trim() || undefined;

  if (fullName.length < 2) {
    return createValidationError('Please enter your full name.');
  }
  if (!EMAIL_REGEX.test(email)) {
    return createValidationError('Please enter a valid email address.');
  }
  if (input.password.length < 8) {
    return createValidationError(
      'Password must be at least 8 characters long.'
    );
  }
  if (phone && !E164_PHONE_REGEX.test(phone)) {
    return createValidationError(
      'Phone number must use international E.164 format (e.g. +919876543210).'
    );
  }
  if (!input.acceptedTerms) {
    return createValidationError(
      'You must accept the SPOTZA Terms of Service and Privacy Policy to register.'
    );
  }

  const resolved = resolveConfiguredClient<AuthSessionResult>();
  if (!resolved.ready) return resolved.failure;

  const { data, error } = await resolved.client.auth.signUp({
    email,
    password: input.password,
    options: {
      emailRedirectTo: getRedirectUrl(),
      data: {
        full_name: fullName,
        ...(phone ? { phone_number: phone } : {}),
      },
    },
  });

  if (error) {
    return failResult(
      'AUTHENTICATION_REQUIRED',
      mapAuthErrorMessage(error.message),
      'supabase'
    );
  }

  return okResult({
    session: data.session,
    user: data.user,
    requiresVerification: !data.session,
  });
}

export async function signInWithEmailPassword(
  input: EmailPasswordLoginInput
): Promise<ServiceResult<AuthSessionResult>> {
  const email = input.email.trim().toLowerCase();
  if (!EMAIL_REGEX.test(email)) {
    return createValidationError('Please enter a valid email address.');
  }
  if (!input.password) {
    return createValidationError('Please enter your password.');
  }

  const resolved = resolveConfiguredClient<AuthSessionResult>();
  if (!resolved.ready) return resolved.failure;

  const { data, error } = await resolved.client.auth.signInWithPassword({
    email,
    password: input.password,
  });

  if (error) {
    return failResult(
      'AUTHENTICATION_REQUIRED',
      mapAuthErrorMessage(error.message),
      'supabase'
    );
  }

  return okResult({
    session: data.session,
    user: data.user,
    requiresVerification: false,
  });
}

export async function sendEmailOtpOrMagicLink(
  input: EmailOtpRequestInput
): Promise<ServiceResult<{ sent: true; email: string }>> {
  const email = input.email.trim().toLowerCase();
  if (!EMAIL_REGEX.test(email)) {
    return createValidationError('Please enter a valid email address.');
  }

  const resolved = resolveConfiguredClient<{ sent: true; email: string }>();
  if (!resolved.ready) return resolved.failure;

  const { error } = await resolved.client.auth.signInWithOtp({
    email,
    options: {
      shouldCreateUser: input.shouldCreateUser ?? true,
      emailRedirectTo: getRedirectUrl(),
    },
  });

  if (error) {
    return failResult(
      'AUTHENTICATION_REQUIRED',
      mapAuthErrorMessage(error.message),
      'supabase'
    );
  }

  return okResult({ sent: true, email });
}

export async function verifyEmailOtpCode(
  input: VerifyEmailOtpInput
): Promise<ServiceResult<AuthSessionResult>> {
  const email = input.email.trim().toLowerCase();
  const token = input.token.trim();

  if (!EMAIL_REGEX.test(email)) {
    return createValidationError('Valid email address is required.');
  }
  if (!OTP_CODE_REGEX.test(token)) {
    return createValidationError('Enter the verification code sent to your email.');
  }

  const resolved = resolveConfiguredClient<AuthSessionResult>();
  if (!resolved.ready) return resolved.failure;

  const { data, error } = await resolved.client.auth.verifyOtp({
    email,
    token,
    type: 'email',
  });

  if (error) {
    return failResult(
      'AUTHENTICATION_REQUIRED',
      mapAuthErrorMessage(error.message),
      'supabase'
    );
  }

  return okResult({
    session: data.session,
    user: data.user,
    requiresVerification: false,
  });
}

export async function sendPhoneOtpCode(
  input: PhoneOtpRequestInput
): Promise<ServiceResult<{ sent: true; phone: string }>> {
  const phone = input.phone.trim();
  if (!E164_PHONE_REGEX.test(phone)) {
    return createValidationError(
      'Enter a valid phone number in international format (e.g. +919876543210).'
    );
  }

  if (input.mode === 'sign-up') {
    if (!input.fullName || input.fullName.trim().length < 2) {
      return createValidationError('Please enter your full name.');
    }
    if (!input.acceptedTerms) {
      return createValidationError(
        'You must accept the SPOTZA Terms of Service and Privacy Policy to register.'
      );
    }
  }

  const resolved = resolveConfiguredClient<{ sent: true; phone: string }>();
  if (!resolved.ready) return resolved.failure;

  const { error } = await resolved.client.auth.signInWithOtp({
    phone,
    options: {
      shouldCreateUser: input.mode === 'sign-up',
      data: input.fullName ? { full_name: input.fullName.trim() } : undefined,
    },
  });

  if (error) {
    return failResult(
      'AUTHENTICATION_REQUIRED',
      mapAuthErrorMessage(error.message),
      'supabase'
    );
  }

  return okResult({ sent: true, phone });
}

export async function verifyPhoneOtpCode(
  input: VerifyPhoneOtpInput
): Promise<ServiceResult<AuthSessionResult>> {
  const phone = input.phone.trim();
  const token = input.token.trim();

  if (!E164_PHONE_REGEX.test(phone)) {
    return createValidationError('Valid phone number is required.');
  }
  if (!OTP_CODE_REGEX.test(token)) {
    return createValidationError('Enter the numeric OTP sent to your phone.');
  }

  const resolved = resolveConfiguredClient<AuthSessionResult>();
  if (!resolved.ready) return resolved.failure;

  const { data, error } = await resolved.client.auth.verifyOtp({
    phone,
    token,
    type: 'sms',
  });

  if (error) {
    return failResult(
      'AUTHENTICATION_REQUIRED',
      mapAuthErrorMessage(error.message),
      'supabase'
    );
  }

  return okResult({
    session: data.session,
    user: data.user,
    requiresVerification: false,
  });
}

export async function requestPasswordRecoveryEmail(
  emailInput: string
): Promise<ServiceResult<{ sent: true; email: string }>> {
  const email = emailInput.trim().toLowerCase();
  if (!EMAIL_REGEX.test(email)) {
    return createValidationError('Please enter a valid email address.');
  }

  const resolved = resolveConfiguredClient<{ sent: true; email: string }>();
  if (!resolved.ready) return resolved.failure;

  const { error } = await resolved.client.auth.resetPasswordForEmail(email, {
    redirectTo: getRedirectUrl('mode=recovery'),
  });

  if (error) {
    return failResult(
      'AUTHENTICATION_REQUIRED',
      mapAuthErrorMessage(error.message),
      'supabase'
    );
  }

  return okResult({ sent: true, email });
}

export async function updateAuthenticatedPassword(
  newPassword: string
): Promise<ServiceResult<User | null>> {
  if (newPassword.length < 8) {
    return createValidationError(
      'New password must be at least 8 characters long.'
    );
  }

  const resolved = resolveConfiguredClient<User | null>();
  if (!resolved.ready) return resolved.failure;

  const { data, error } = await resolved.client.auth.updateUser({
    password: newPassword,
  });

  if (error) {
    return failResult(
      'AUTHENTICATION_REQUIRED',
      mapAuthErrorMessage(error.message),
      'supabase'
    );
  }

  return okResult(data.user);
}

export async function signOutSupabaseAuth(): Promise<ServiceResult<null>> {
  const resolved = resolveConfiguredClient<null>();
  if (!resolved.ready) return resolved.failure;

  const { error } = await resolved.client.auth.signOut();
  if (error) {
    return failResult(
      'AUTHENTICATION_REQUIRED',
      mapAuthErrorMessage(error.message),
      'supabase'
    );
  }

  return okResult(null);
}
