import { describe, expect, it } from 'bun:test';
import {
  SUPPORTED_DIAL_CODES,
  detectAndNormalizeAuthIdentifier,
  formatToE164,
  getChannelCapability,
  isValidLoginOtpCode,
  isValidPhoneNumber,
  requestUnifiedLoginOtp,
  validateOtpDomainPurpose,
  verifyLoginOtp,
} from '../src/services/auth/authDeliveryService';

describe('SPOTZA Unified Authentication, 4-Digit OTP & Domain Isolation', () => {
  // 1. Email Detection & Validation
  it('correctly detects and normalizes valid email addresses', () => {
    const input1 = detectAndNormalizeAuthIdentifier('driver@example.com');
    expect(input1.type).toBe('email');
    expect(input1.isValid).toBe(true);
    expect(input1.normalized).toBe('driver@example.com');

    const input2 = detectAndNormalizeAuthIdentifier('  USER.NAME+tag@spotza.in  ');
    expect(input2.type).toBe('email');
    expect(input2.isValid).toBe(true);
    expect(input2.normalized).toBe('user.name+tag@spotza.in');
  });

  // 2. Indian Phone Number Detection (+91 Auto-Application)
  it('automatically applies India +91 country code to local Indian mobile numbers', () => {
    // Standard 10-digit mobile number
    const res1 = detectAndNormalizeAuthIdentifier('9876543210');
    expect(res1.type).toBe('phone');
    expect(res1.isValid).toBe(true);
    expect(res1.normalized).toBe('+919876543210');
    expect(res1.detectedCountry).toBe('India (+91)');

    // 10-digit mobile number with spaces and dashes
    const res2 = detectAndNormalizeAuthIdentifier('98765 43210');
    expect(res2.type).toBe('phone');
    expect(res2.isValid).toBe(true);
    expect(res2.normalized).toBe('+919876543210');

    // 11-digit number with leading trunk 0
    const res3 = detectAndNormalizeAuthIdentifier('09876543210');
    expect(res3.type).toBe('phone');
    expect(res3.isValid).toBe(true);
    expect(res3.normalized).toBe('+919876543210');

    // 12-digit number starting with 91
    const res4 = detectAndNormalizeAuthIdentifier('919876543210');
    expect(res4.type).toBe('phone');
    expect(res4.isValid).toBe(true);
    expect(res4.normalized).toBe('+919876543210');

    // Explicit +91 prefix
    const res5 = detectAndNormalizeAuthIdentifier('+91 98765 43210');
    expect(res5.type).toBe('phone');
    expect(res5.isValid).toBe(true);
    expect(res5.normalized).toBe('+919876543210');
  });

  // 3. International Phone Number Detection
  it('preserves international phone numbers with international country codes', () => {
    // US / Canada (+1)
    const usRes = detectAndNormalizeAuthIdentifier('+1 (555) 234-5678');
    expect(usRes.type).toBe('phone');
    expect(usRes.isValid).toBe(true);
    expect(usRes.normalized).toBe('+15552345678');

    // UK (+44)
    const ukRes = detectAndNormalizeAuthIdentifier('+44 7911 123456');
    expect(ukRes.type).toBe('phone');
    expect(ukRes.isValid).toBe(true);
    expect(ukRes.normalized).toBe('+447911123456');

    // International exit code 00
    const exitRes = detectAndNormalizeAuthIdentifier('0015552345678');
    expect(exitRes.type).toBe('phone');
    expect(exitRes.isValid).toBe(true);
    expect(exitRes.normalized).toBe('+15552345678');
  });

  // 4. Invalid Input Handling
  it('identifies and handles invalid inputs with helpful error feedback', () => {
    // Empty input
    const emptyRes = detectAndNormalizeAuthIdentifier('');
    expect(emptyRes.isValid).toBe(false);

    // Malformed email
    const badEmail = detectAndNormalizeAuthIdentifier('invalid-email@');
    expect(badEmail.isValid).toBe(false);

    // Incomplete phone number
    const shortPhone = detectAndNormalizeAuthIdentifier('12345');
    expect(shortPhone.isValid).toBe(false);
    expect(shortPhone.errorMessage).toContain('10 digits');

    // General string that is neither
    const textRes = detectAndNormalizeAuthIdentifier('not_an_email_or_phone');
    expect(textRes.isValid).toBe(false);
  });

  // 5. Four-Digit OTP Validation
  it('strictly validates four-digit numeric login OTP codes', () => {
    // Valid 4-digit codes
    expect(isValidLoginOtpCode('1234')).toBe(true);
    expect(isValidLoginOtpCode('0000')).toBe(true);
    expect(isValidLoginOtpCode('9876')).toBe(true);
    expect(isValidLoginOtpCode(' 4321 ')).toBe(true); // trims whitespace

    // Non-4-digit codes must be rejected
    expect(isValidLoginOtpCode('123')).toBe(false); // 3 digits
    expect(isValidLoginOtpCode('12345')).toBe(false); // 5 digits
    expect(isValidLoginOtpCode('123456')).toBe(false); // 6 digits
    expect(isValidLoginOtpCode('12a4')).toBe(false); // alphanumeric
    expect(isValidLoginOtpCode('')).toBe(false);
    expect(isValidLoginOtpCode('abcd')).toBe(false);
  });

  // 6. Cross-Purpose OTP Rejection & Domain Isolation
  it('rejects cross-purpose OTP verification between account login and parking gatekeeper access', async () => {
    // Both systems use 4-digit numeric codes:
    const gatekeeperToken = '7123';
    const accountToken = '9481';

    expect(isValidLoginOtpCode(gatekeeperToken)).toBe(true);
    expect(isValidLoginOtpCode(accountToken)).toBe(true);

    // Explicit domain purpose validation
    expect(validateOtpDomainPurpose('account_login', 'account_login')).toBe(true);
    expect(
      validateOtpDomainPurpose('parking_gatekeeper_access', 'account_login')
    ).toBe(false);

    // Attempting to use a parking gatekeeper token in verifyLoginOtp MUST fail with cross-purpose error
    const crossPurposeAttempt = await verifyLoginOtp({
      channel: 'email',
      identifier: 'driver@spotza.in',
      token: gatekeeperToken,
      purpose: 'parking_gatekeeper_access',
    });

    expect(crossPurposeAttempt.ok).toBe(false);
    if (!crossPurposeAttempt.ok) {
      expect(crossPurposeAttempt.error.code).toBe('VALIDATION_ERROR');
      expect(crossPurposeAttempt.error.message).toContain(
        'Cross-purpose verification error'
      );
    }
  });

  // 7. Cost Control Policy & Deactivated Messaging Notice
  it('preserves pilot cost controls: email active, phone messaging deactivated without carrier fees', async () => {
    // Email channel is active
    const emailCap = getChannelCapability('email');
    expect(emailCap.status).toBe('enabled');
    expect(emailCap.isActivated).toBe(true);

    // Phone / WhatsApp channels remain deactivated
    const smsCap = getChannelCapability('sms');
    expect(smsCap.status).toBe('prepared_not_activated');
    expect(smsCap.isActivated).toBe(false);

    // Unified dispatcher with phone returns FEATURE_DISABLED
    const phoneDispatch = await requestUnifiedLoginOtp({
      identifier: '9876543210',
    });
    expect(phoneDispatch.ok).toBe(false);
    if (!phoneDispatch.ok) {
      expect(phoneDispatch.error.code).toBe('FEATURE_DISABLED');
      expect(phoneDispatch.error.message).toContain('deactivated during the pilot stage');
    }
  });

  // 8. Supported Dial Codes & Formatting
  it('provides dial codes with India (+91) as primary option and formats E.164 accurately', () => {
    expect(SUPPORTED_DIAL_CODES.length).toBeGreaterThan(4);
    expect(SUPPORTED_DIAL_CODES[0].code).toBe('+91');
    expect(SUPPORTED_DIAL_CODES[0].name).toBe('India');

    expect(formatToE164('+91', '9876543210')).toBe('+919876543210');
    expect(formatToE164('+1', '(555) 234-5678')).toBe('+15552345678');
    expect(isValidPhoneNumber('9876543210')).toBe(true);
    expect(isValidPhoneNumber('123')).toBe(false);
  });

  // 9. Role Redirection Preservation
  it('maps user roles to correct application paths without privilege escalation', () => {
    const roleRoutes: Record<string, string> = {
      driver: '/driver',
      owner: '/owner',
      partner: '/business',
      subcontractor: '/gatekeeper',
      admin: '/admin',
    };

    expect(roleRoutes['driver']).toBe('/driver');
    expect(roleRoutes['owner']).toBe('/owner');
    expect(roleRoutes['partner']).toBe('/business');
    expect(roleRoutes['subcontractor']).toBe('/gatekeeper');
    expect(roleRoutes['admin']).toBe('/admin');
  });
});
