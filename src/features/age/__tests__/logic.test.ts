import { UNKNOWN_AGE, type AgeStatus } from '../../../lib/ageGate';
import {
  ageBandFor,
  ageFromProfile,
  ageOn,
  approvalError,
  birthYears,
  formatCountdown,
  formatLinkCode,
  gateFor,
  isFutureBirth,
  isStoredCodeCurrent,
  normalizeLinkCode,
  parseAgeResult,
  parseChildren,
  parseConsent,
  refusalAction,
  secondsLeft,
} from '../logic';

const at = (y: number, m: number, d: number) => new Date(y, m - 1, d, 12);
const age = (band: AgeStatus['band'], source: AgeStatus['source'] = 'server'): AgeStatus => ({ band, consent: null, source });

describe('age from birth month and year', () => {
  it('counts the birthday as passed only once the birth month is over (same rule as the server)', () => {
    expect(ageOn(2013, 12, at(2026, 12, 1))).toBe(12);
    expect(ageOn(2013, 12, at(2026, 12, 30))).toBe(12);
    expect(ageOn(2013, 12, at(2026, 12, 31))).toBe(12);
    expect(ageOn(2013, 12, at(2027, 1, 1))).toBe(13);
    expect(ageOn(2013, 11, at(2026, 12, 1))).toBe(13);
    expect(ageOn(2013, 1, at(2026, 12, 25))).toBe(13);
  });

  it('handles February in leap and normal years', () => {
    expect(ageOn(2012, 2, at(2027, 2, 28))).toBe(14);
    expect(ageOn(2012, 2, at(2027, 3, 1))).toBe(15);
    expect(ageOn(2012, 2, at(2028, 2, 29))).toBe(15);
    expect(ageOn(2012, 2, at(2028, 3, 1))).toBe(16);
  });

  it('splits the bands at 13 and 18', () => {
    const now = at(2026, 12, 25);
    expect(ageBandFor(2013, 12, now)).toBe('under_13');
    expect(ageBandFor(2013, 11, now)).toBe('teen');
    expect(ageBandFor(2008, 12, now)).toBe('teen'); // turns 18 on the 31st
    expect(ageBandFor(2008, 11, now)).toBe('adult');
  });

  it('offers every year and rejects months that have not happened', () => {
    const now = at(2026, 12, 25);
    expect(birthYears(now)[0]).toBe(2026);
    expect(birthYears(now)).toContain(1926);
    expect(isFutureBirth(2026, 12, now)).toBe(false);
    expect(isFutureBirth(2026, 12, at(2026, 11, 1))).toBe(true);
    expect(isFutureBirth(2027, 1, now)).toBe(true);
  });
});

describe('route guard', () => {
  it('keeps signed-out players on the auth screens', () => {
    expect(gateFor({ signedIn: false, hasProfile: false, age: UNKNOWN_AGE })).toBe('signedOut');
  });

  it('puts the age step before everything for any account without an age band', () => {
    expect(gateFor({ signedIn: true, hasProfile: false, age: age(null) })).toBe('age');
    expect(gateFor({ signedIn: true, hasProfile: true, age: age(null) })).toBe('age'); // existing players
    expect(gateFor({ signedIn: true, hasProfile: true, age: age(null, 'cache') })).toBe('age');
  });

  it('moves on once the band is known, even before the server has stored it', () => {
    expect(gateFor({ signedIn: true, hasProfile: false, age: age('teen', 'local') })).toBe('onboarding');
    expect(gateFor({ signedIn: true, hasProfile: true, age: age('teen') })).toBe('app');
    expect(gateFor({ signedIn: true, hasProfile: true, age: age('adult') })).toBe('app');
  });

  it('never blocks on age just because it could not be loaded', () => {
    expect(gateFor({ signedIn: true, hasProfile: true, age: UNKNOWN_AGE })).toBe('app');
    expect(gateFor({ signedIn: true, hasProfile: true, age: age(null, 'unsupported') })).toBe('app');
  });
});

describe('parent link codes', () => {
  it('normalises what a parent types and formats what a teen reads', () => {
    expect(normalizeLinkCode(' abcd-23 45xyzq9')).toBe('ABCD2345XY');
    expect(formatLinkCode('abcde23456')).toBe('ABCDE 23456');
    expect(formatLinkCode('abc')).toBe('ABC');
    expect(formatLinkCode('')).toBe('');
  });

  it('counts down to expiry', () => {
    const now = Date.parse('2026-12-25T10:00:00Z');
    expect(secondsLeft('2026-12-25T10:10:05Z', now)).toBe(605);
    expect(secondsLeft('2026-12-25T09:00:00Z', now)).toBe(0);
    expect(secondsLeft(null, now)).toBe(0);
    expect(secondsLeft('nonsense', now)).toBe(0);
    expect(formatCountdown(605)).toBe('10:05');
    expect(formatCountdown(48 * 3600 - 1)).toBe('47:59:59');
    expect(formatCountdown(-5)).toBe('00:00');
  });

  it('keeps a saved code only while the server still holds that one', () => {
    const now = Date.parse('2026-12-25T10:00:00Z');
    const saved = { code: 'ABCD2345', expiresAt: '2026-12-27T10:00:00.123456+00:00' };
    expect(isStoredCodeCurrent(saved, '2026-12-27T10:00:00.123456+00:00', now)).toBe(true);
    expect(isStoredCodeCurrent(saved, '2026-12-27T11:00:00+00:00', now)).toBe(false); // newer code elsewhere
    expect(isStoredCodeCurrent(saved, null, now)).toBe(false); // used or withdrawn
    expect(isStoredCodeCurrent(saved, saved.expiresAt, Date.parse('2026-12-28T00:00:00Z'))).toBe(false);
  });
});

describe('server payloads', () => {
  it('reads age fields from the profile row only when it has them', () => {
    expect(ageFromProfile({ id: 'x' })).toBeNull();
    expect(ageFromProfile(null)).toBeNull();
    expect(ageFromProfile({ age_band: null })).toEqual({ band: null, consent: null, source: 'server' });
    expect(ageFromProfile({ age_band: 'teen', consent_status: 'pending' })).toEqual({ band: 'teen', consent: 'pending', source: 'server' });
  });

  it('parses get_my_consent and complete_age_and_terms', () => {
    const mine = parseConsent({ age_band: 'teen', consent_status: 'granted', parent: { display_name: 'Asha' }, code_expires_at: null });
    expect(mine.status).toEqual({ band: 'teen', consent: 'granted', source: 'server' });
    expect(mine.parentName).toBe('Asha');
    expect(parseAgeResult({ age_band: 'teen', consent_status: 'pending', saved: false })).toEqual({ band: 'teen', consent: 'pending', saved: false });
    expect(parseAgeResult(null)).toBeNull();
  });

  it('treats a returned {ok:false} approval as an error', () => {
    expect(approvalError({ ok: false, error: 'invalid_code' })).toBe('invalid_code');
    expect(approvalError({ ok: true, child_id: 'c' })).toBeNull();
  });

  it('marks revoked children', () => {
    const rows = parseChildren([
      { child_id: 'a', username: 'kid', display_name: '', avatar_url: null, granted_at: null, consent_status: 'revoked' },
      { nope: true },
    ]);
    expect(rows).toEqual([{ child_id: 'a', username: 'kid', display_name: 'kid', avatar_url: null, granted_at: null, revoked: true }]);
  });
});

describe('under-13 refusal on this phone', () => {
  const at = Date.parse('2026-12-25T10:00:00Z');
  const refusal = { at, uid: 'child' };
  const hour = 3600_000;
  const account = (uid: string, createdAt: string, hasProfile = false) => ({ uid, createdAt, hasProfile });

  it('deletes the refused account again and any new account made to retry', () => {
    expect(refusalAction(refusal, account('child', '2026-12-25T09:00:00Z'), at + 100 * hour)).toBe('delete');
    // A different, brand-new account on the same phone (e.g. a parent) is never deleted, only held back for a day.
    expect(refusalAction(refusal, account('new', '2026-12-25T10:05:00Z'), at + hour)).toBe('signOut');
  });

  it('never deletes an older account on a shared phone', () => {
    expect(refusalAction(refusal, account('sibling', '2026-01-01T00:00:00Z', true), at + hour)).toBe('signOut');
    expect(refusalAction(refusal, account('sibling', '2026-01-01T00:00:00Z'), at + hour)).toBe('signOut');
  });

  it('expires after a day', () => {
    expect(refusalAction(refusal, account('new', '2026-12-26T11:00:00Z'), at + 25 * hour)).toBe('none');
    expect(refusalAction(null, account('new', '2026-12-25T10:05:00Z'))).toBe('none');
  });
});
