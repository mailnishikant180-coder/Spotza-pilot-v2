import {
  sendEmailOtpOrMagicLink,
  verifyEmailOtpCode,
  type AuthSessionResult,
} from './supabaseAuthService';
import {
  createValidationError,
  failResult,
  okResult,
  type ServiceResult,
} from '../supabase/serviceUtils';

export type AuthDeliveryChannel = 'email' | 'sms' | 'whatsapp';

export type DeliveryChannelStatus = 'enabled' | 'prepared_not_activated';

export type OtpDomainPurpose = 'account_login' | 'parking_gatekeeper_access';

export interface ChannelCapability {
  channel: AuthDeliveryChannel;
  displayName: string;
  status: DeliveryChannelStatus;
  isActivated: boolean;
  statusDescription: string;
}

export interface CountryDialOption {
  code: string;
  name: string;
  flag: string;
}

export const SUPPORTED_DIAL_CODES: readonly CountryDialOption[] = [
  { code: '+91', name: 'India', flag: '🇮🇳' },
  { code: '+1', name: 'United States / Canada', flag: '🇺🇸' },
  { code: '+44', name: 'United Kingdom', flag: '🇬🇧' },
  { code: '+971', name: 'United Arab Emirates', flag: '🇦🇪' },
  { code: '+65', name: 'Singapore', flag: '🇸🇬' },
  { code: '+61', name: 'Australia', flag: '🇦🇺' },
  { code: '+49', name: 'Germany', flag: '🇩🇪' },
];

export interface LoginOtpRequest {
  channel: AuthDeliveryChannel;
  email?: string;
  countryCode?: string;
  phone?: string;
  sendViaWhatsApp?: boolean;
}

export interface UnifiedLoginOtpRequest {
  identifier: string; // email or mobile number
  sendViaWhatsApp?: boolean;
}

export interface VerifyLoginOtpRequest {
  channel: AuthDeliveryChannel;
  identifier: string; // email or e.164 phone
  token: string;
  purpose?: OtpDomainPurpose;
}

export interface DeliveryOtpResult {
  sent: boolean;
  channel: AuthDeliveryChannel;
  destination: string;
  cooldownSeconds: number;
  message: string;
}

export interface DetectedIdentifier {
  type: 'email' | 'phone' | 'invalid';
  rawInput: string;
  normalized: string;
  isValid: boolean;
  detectedCountry?: string;
  errorMessage?: string;
}

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const FOUR_DIGIT_LOGIN_OTP_REGEX = /^\d{4}$/;
const DEFAULT_COOLDOWN_SECONDS = 60;

/**
 * Registry of delivery channel readiness for SPOTZA pilot stage.
 * In accordance with cost controls, SMS and WhatsApp channels remain in 'prepared_not_activated'
 * state until carrier provider subscriptions are funded post-revenue.
 */
export const DELIVERY_CHANNEL_CAPABILITIES: Record<
  AuthDeliveryChannel,
  ChannelCapability
> = {
  email: {
    channel: 'email',
    displayName: 'Email OTP',
    status: 'enabled',
    isActivated: true,
    statusDescription:
      'Live passwordless authentication channel via Supabase Auth email delivery.',
  },
  sms: {
    channel: 'sms',
    displayName: 'SMS Phone OTP',
    status: 'prepared_not_activated',
    isActivated: false,
    statusDescription:
      'Phone SMS OTP is architecturally prepared but deactivated during the initial pilot phase to avoid third-party carrier messaging fees.',
  },
  whatsapp: {
    channel: 'whatsapp',
    displayName: 'WhatsApp OTP',
    status: 'prepared_not_activated',
    isActivated: false,
    statusDescription:
      'WhatsApp OTP is architecturally prepared and will be activated alongside commercial business API provider integration post-funding.',
  },
};

/**
 * Returns capability and activation status for an authentication delivery channel.
 */
export function getChannelCapability(
  channel: AuthDeliveryChannel
): ChannelCapability {
  return DELIVERY_CHANNEL_CAPABILITIES[channel];
}

/**
 * Automatically detects whether an input is an email or phone number.
 * - If an Indian mobile number is entered without country code (10 digits, or 11 with leading 0),
 *   automatically applies India's +91 country code.
 * - Preserves international number support (e.g. +1, +44, etc.).
 */
export function detectAndNormalizeAuthIdentifier(raw: string): DetectedIdentifier {
  const input = raw.trim();
  if (!input) {
    return {
      type: 'invalid',
      rawInput: raw,
      normalized: '',
      isValid: false,
      errorMessage: 'Please enter an email address or mobile phone number.',
    };
  }

  // Check if input contains '@' or alphabetical letters typical of email addresses
  if (input.includes('@') || /[a-zA-Z]/.test(input)) {
    const isEmail = EMAIL_REGEX.test(input.toLowerCase());
    return {
      type: isEmail ? 'email' : 'invalid',
      rawInput: raw,
      normalized: input.toLowerCase(),
      isValid: isEmail,
      errorMessage: isEmail ? undefined : 'Please enter a valid email address.',
    };
  }

  // Phone number parsing: strip separators (spaces, dashes, parentheses, dots)
  const cleanPhone = input.replace(/[\s\-\(\)\.]/g, '');

  // International format with leading '+'
  if (cleanPhone.startsWith('+')) {
    const digitsOnly = cleanPhone.slice(1);
    if (/^\d{7,15}$/.test(digitsOnly)) {
      const isIndia = cleanPhone.startsWith('+91');
      return {
        type: 'phone',
        rawInput: raw,
        normalized: cleanPhone,
        isValid: true,
        detectedCountry: isIndia ? 'India (+91)' : 'International',
      };
    }
    return {
      type: 'phone',
      rawInput: raw,
      normalized: cleanPhone,
      isValid: false,
      errorMessage: 'International phone numbers must contain 7 to 15 digits.',
    };
  }

  // International format with leading '00'
  if (cleanPhone.startsWith('00')) {
    const digitsOnly = cleanPhone.slice(2);
    if (/^\d{7,15}$/.test(digitsOnly)) {
      return {
        type: 'phone',
        rawInput: raw,
        normalized: `+${digitsOnly}`,
        isValid: true,
        detectedCountry: 'International',
      };
    }
  }

  // Indian number starting with 91 followed by 10 digits (e.g., 919876543210)
  if (cleanPhone.startsWith('91') && cleanPhone.length === 12 && /^\d+$/.test(cleanPhone)) {
    return {
      type: 'phone',
      rawInput: raw,
      normalized: `+${cleanPhone}`,
      isValid: true,
      detectedCountry: 'India (+91)',
    };
  }

  // Indian mobile number starting with leading trunk '0' followed by 10 digits
  if (cleanPhone.startsWith('0') && cleanPhone.length === 11 && /^\d+$/.test(cleanPhone)) {
    const nationalNumber = cleanPhone.slice(1);
    return {
      type: 'phone',
      rawInput: raw,
      normalized: `+91${nationalNumber}`,
      isValid: true,
      detectedCountry: 'India (+91)',
    };
  }

  // Standard 10-digit Indian mobile number (e.g. 9876543210) -> auto apply +91
  if (cleanPhone.length === 10 && /^\d{10}$/.test(cleanPhone)) {
    return {
      type: 'phone',
      rawInput: raw,
      normalized: `+91${cleanPhone}`,
      isValid: true,
      detectedCountry: 'India (+91)',
    };
  }

  // Digits only but invalid length
  if (/^\d+$/.test(cleanPhone)) {
    return {
      type: 'phone',
      rawInput: raw,
      normalized: cleanPhone,
      isValid: false,
      errorMessage:
        cleanPhone.length < 10
          ? 'Mobile numbers must contain 10 digits (or include country code with +).'
          : 'Please enter a 10-digit mobile number or prefix with your country code (e.g. +1).',
    };
  }

  return {
    type: 'invalid',
    rawInput: raw,
    normalized: input,
    isValid: false,
    errorMessage: 'Please enter a valid email address or 10-digit mobile number.',
  };
}

/**
 * Formats a local phone number with its country dial code into E.164 format.
 */
export function formatToE164(countryCode: string, localPhone: string): string {
  const digitsOnly = localPhone.replace(/\D/g, '');
  const cleanCode = countryCode.startsWith('+') ? countryCode : `+${countryCode}`;
  return `${cleanCode}${digitsOnly}`;
}

/**
 * Validates whether a phone number meets international format requirements.
 */
export function isValidPhoneNumber(localPhone: string): boolean {
  const digitsOnly = localPhone.replace(/\D/g, '');
  return digitsOnly.length >= 7 && digitsOnly.length <= 15;
}

/**
 * Validates the 4-digit numeric login OTP constraint.
 * NOTE: Account login uses a 4-digit OTP, strictly distinct by purpose, service, and context
 * from SPOTZA's 4-digit parking gatekeeper entry/exit OTPs.
 */
export function isValidLoginOtpCode(code: string): boolean {
  return FOUR_DIGIT_LOGIN_OTP_REGEX.test(code.trim());
}

/**
 * Validates domain purpose isolation between Account Authentication and Parking Gatekeeper access.
 */
export function validateOtpDomainPurpose(
  actualPurpose: OtpDomainPurpose,
  expectedPurpose: OtpDomainPurpose = 'account_login'
): boolean {
  return actualPurpose === expectedPurpose;
}

/**
 * Unified request dispatcher that automatically detects email vs mobile number.
 */
export async function requestUnifiedLoginOtp(
  request: UnifiedLoginOtpRequest
): Promise<ServiceResult<DeliveryOtpResult>> {
  const detected = detectAndNormalizeAuthIdentifier(request.identifier);

  if (!detected.isValid) {
    return createValidationError<DeliveryOtpResult>(
      detected.errorMessage || 'Invalid email address or mobile number.'
    );
  }

  if (detected.type === 'email') {
    return requestLoginOtp({
      channel: 'email',
      email: detected.normalized,
    });
  }

  // Detected as Phone: Respect cost-control pilot guidelines
  return requestLoginOtp({
    channel: 'sms',
    phone: detected.normalized,
    sendViaWhatsApp: request.sendViaWhatsApp,
  });
}

/**
 * Provider-independent request dispatcher for passwordless account login OTPs.
 */
export async function requestLoginOtp(
  request: LoginOtpRequest
): Promise<ServiceResult<DeliveryOtpResult>> {
  const channel = request.channel;

  if (channel === 'email') {
    const rawEmail = request.email?.trim().toLowerCase() ?? '';
    if (!EMAIL_REGEX.test(rawEmail)) {
      return createValidationError<DeliveryOtpResult>(
        'Please enter a valid email address.'
      );
    }

    // Call Supabase passwordless email OTP with user auto-creation enabled
    const res = await sendEmailOtpOrMagicLink({
      email: rawEmail,
      shouldCreateUser: true,
    });

    if (!res.ok) {
      return {
        ok: false,
        source: res.source,
        error: res.error,
      };
    }

    return okResult<DeliveryOtpResult>({
      sent: true,
      channel: 'email',
      destination: rawEmail,
      cooldownSeconds: DEFAULT_COOLDOWN_SECONDS,
      message: `A 4-digit login code has been sent to ${rawEmail}. Please check your inbox or spam folder.`,
    });
  }

  // Phone Channel (SMS or WhatsApp)
  const countryCode = request.countryCode ?? '+91';
  const localPhone = request.phone?.trim() ?? '';

  if (!isValidPhoneNumber(localPhone)) {
    return createValidationError<DeliveryOtpResult>(
      'Please enter a valid mobile phone number.'
    );
  }

  const destinationE164 = localPhone.startsWith('+')
    ? localPhone
    : formatToE164(countryCode, localPhone);

  const selectedSubChannel = request.sendViaWhatsApp ? 'whatsapp' : 'sms';
  const capability = DELIVERY_CHANNEL_CAPABILITIES[selectedSubChannel];

  // In accordance with cost controls, prevent actual paid API invocation
  return failResult<DeliveryOtpResult>(
    'FEATURE_DISABLED',
    `${capability.displayName} (${destinationE164}) is prepared for carrier activation and deactivated during the pilot stage to protect funds from messaging charges. Please enter your email address for instant passwordless login.`,
    'unconfigured'
  );
}

/**
 * Validates and executes 4-digit login OTP verification.
 * Enforces strict domain separation to ensure parking gatekeeper OTPs cannot authenticate accounts.
 */
export async function verifyLoginOtp(
  request: VerifyLoginOtpRequest
): Promise<ServiceResult<AuthSessionResult>> {
  const cleanToken = request.token.trim();

  // Enforce purpose separation
  if (request.purpose && !validateOtpDomainPurpose(request.purpose, 'account_login')) {
    return createValidationError<AuthSessionResult>(
      'Cross-purpose verification error: Parking gatekeeper OTP cannot be used for account authentication.'
    );
  }

  if (!isValidLoginOtpCode(cleanToken)) {
    return createValidationError<AuthSessionResult>(
      'Enter the valid 4-digit numeric login code.'
    );
  }

  if (request.channel === 'email') {
    const rawEmail = request.identifier.trim().toLowerCase();
    if (!EMAIL_REGEX.test(rawEmail)) {
      return createValidationError<AuthSessionResult>(
        'Valid email address is required.'
      );
    }

    const res = await verifyEmailOtpCode({
      email: rawEmail,
      token: cleanToken,
    });

    if (!res.ok) {
      return {
        ok: false,
        source: res.source,
        error: {
          code: res.error.code,
          message:
            res.error.message.includes('expired') ||
            res.error.message.includes('invalid')
              ? 'Invalid or expired 4-digit code. Please check your email or request a fresh OTP.'
              : res.error.message,
        },
      };
    }

    return res;
  }

  // Phone verification is not activated in pilot stage
  return failResult<AuthSessionResult>(
    'FEATURE_DISABLED',
    'Phone OTP verification is currently deactivated for pilot cost control.',
    'unconfigured'
  );
}
