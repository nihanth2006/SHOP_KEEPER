import { describe, expect, test } from 'bun:test';
import {
  describeResetRequest,
  describeUpdateError,
  isRecoveryUrl,
  parseRecoveryLink,
  RESET_REQUESTED_MESSAGE,
} from './newPasswordRecoveryRules';

describe('recovery links', () => {
  test('web and app links with tokens', () => {
    for (const base of ['https://x.netlify.app/reset-password', 'picklepro://reset-password', 'https://x.netlify.app/']) {
      const url = `${base}#access_token=a&refresh_token=b&type=recovery`;
      expect(parseRecoveryLink(url)).toEqual({ kind: 'tokens', accessToken: 'a', refreshToken: 'b' });
      expect(isRecoveryUrl(url)).toBe(true);
    }
  });
  test('expired or reused link', () => {
    const link = parseRecoveryLink('https://x/reset-password#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid');
    expect(link).toEqual({ kind: 'error', code: 'otp_expired', description: 'Email link is invalid' });
  });
  test('other links are not recovery links', () => {
    expect(parseRecoveryLink('https://x/#access_token=a&refresh_token=b&type=invite').kind).toBe('none');
    expect(parseRecoveryLink('https://x/reset-password').kind).toBe('none');
    expect(isRecoveryUrl('https://x/?token_hash=t&type=signup')).toBe(false);
  });
});

describe('messages', () => {
  test('a sent link and an unknown account read the same', () => {
    expect(describeResetRequest(null).message).toBe(RESET_REQUESTED_MESSAGE);
    expect(describeResetRequest({ message: 'User not found' }).message).toBe(RESET_REQUESTED_MESSAGE);
  });
  test('rate limit, delivery failure and network', () => {
    expect(describeResetRequest({ status: 429, message: 'email rate limit exceeded' }).message).toContain('wait');
    const delivery = describeResetRequest({ code: 'email_address_not_authorized', message: 'Email address not authorized' });
    expect(delivery.ok).toBe(false);
    expect(delivery.message).not.toContain('authorized');
    expect(describeResetRequest({ message: 'Failed to fetch' }).message).toContain('connection');
  });
  test('update errors never echo server text', () => {
    expect(describeUpdateError({ message: 'Auth session missing!' }).expired).toBe(true);
    expect(describeUpdateError({ code: 'same_password' }).message).toContain('different');
    expect(describeUpdateError({ message: 'Password is known to be weak' }).message).toContain('weak');
    expect(describeUpdateError({ message: 'db exploded at 10.0.0.1' }).message).not.toContain('10.0');
  });
});
