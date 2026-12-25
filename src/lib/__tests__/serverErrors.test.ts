import { BLOCKED_CONTENT_MESSAGE, friendlyServerCode, RATE_LIMITED_MESSAGE } from '../serverErrors';

describe('friendlyServerCode', () => {
  it('maps rate_limited from message, code, hint or details', () => {
    expect(friendlyServerCode({ message: 'rate_limited' })).toBe(RATE_LIMITED_MESSAGE);
    expect(friendlyServerCode({ code: 'rate_limited', message: '' })).toBe(RATE_LIMITED_MESSAGE);
    expect(friendlyServerCode({ code: 'P0001', message: 'x', hint: 'rate_limited' })).toBe(RATE_LIMITED_MESSAGE);
    expect(friendlyServerCode({ message: 'ERROR: rate_limited (30 per hour)' })).toBe(RATE_LIMITED_MESSAGE);
    expect(friendlyServerCode('RATE_LIMITED')).toBe(RATE_LIMITED_MESSAGE);
  });

  it('maps blocked_content', () => {
    expect(friendlyServerCode({ message: 'blocked_content' })).toBe(BLOCKED_CONTENT_MESSAGE);
    expect(friendlyServerCode({ details: 'blocked_content: slur' })).toBe(BLOCKED_CONTENT_MESSAGE);
  });

  it('uses the agreed copy', () => {
    expect(RATE_LIMITED_MESSAGE).toBe('Slow down a bit — try again in a few minutes.');
    expect(BLOCKED_CONTENT_MESSAGE).toBe('That message breaks our community rules. Keep it friendly.');
  });

  it('ignores other errors and look-alike words', () => {
    expect(friendlyServerCode(null)).toBeNull();
    expect(friendlyServerCode(new Error('boom'))).toBeNull();
    expect(friendlyServerCode({ message: 'not_rate_limited_really' })).toBeNull();
    expect(friendlyServerCode({ message: 'rate_limited_extra' })).toBeNull();
    expect(friendlyServerCode({ code: '42501', message: 'permission denied' })).toBeNull();
  });
});

describe('age and consent codes', () => {
  it('maps the age gate refusals', () => {
    expect(friendlyServerCode({ message: 'age_band_mismatch', hint: 'age_band_mismatch' })).toBe(
      "You can't contact this player.",
    );
    expect(friendlyServerCode({ message: 'consent_required' })).toMatch(/parent/i);
    expect(friendlyServerCode({ message: 'age_required' })).toMatch(/birth month/i);
    expect(friendlyServerCode({ message: 'under_13' })).toMatch(/13 and up/);
  });

  it('maps the parent approval refusals', () => {
    expect(friendlyServerCode(new Error('invalid_code'))).toMatch(/wrong or has expired/);
    expect(friendlyServerCode({ message: 'adult_required' })).toMatch(/adult/i);
    expect(friendlyServerCode({ message: 'cannot_approve_self' })).toMatch(/own account/);
    expect(friendlyServerCode({ message: 'child_limit' })).toMatch(/4 children/);
    for (const code of ['not_a_teen', 'already_approved', 'child_not_found', 'birth_month_locked', 'invalid_birth_date', 'invalid_terms_version']) {
      expect(friendlyServerCode({ message: code })).toEqual(expect.any(String));
    }
  });

  it('maps the new parent account checks', () => {
    expect(friendlyServerCode({ message: 'parent_account_too_new', hint: 'parent_account_too_new' })).toBe(
      'Parent accounts must be at least 7 days old before they can approve a child.',
    );
    expect(friendlyServerCode({ message: 'email_not_confirmed' })).toBe('Confirm your email address first, then try again.');
  });
});
