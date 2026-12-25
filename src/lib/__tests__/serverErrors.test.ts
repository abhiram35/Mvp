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

describe('age and safety codes', () => {
  it('maps the age step refusals', () => {
    expect(friendlyServerCode({ message: 'age_required' })).toMatch(/birth month/i);
    expect(friendlyServerCode({ message: 'under_13' })).toMatch(/13 and up/);
    for (const code of ['birth_month_locked', 'invalid_birth_date', 'invalid_terms_version']) {
      expect(friendlyServerCode({ message: code })).toEqual(expect.any(String));
    }
  });

  it('maps who-can-message and teen setting refusals', () => {
    expect(friendlyServerCode({ message: 'dm_not_allowed', hint: 'dm_not_allowed' })).toBe(
      'This player only accepts messages from friends.',
    );
    expect(friendlyServerCode({ message: 'not_allowed_for_teens' })).toBe('That setting isn’t available for players under 18.');
  });
});
