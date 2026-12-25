import { UNKNOWN_AGE, type AgeStatus } from '../../../lib/ageGate';
import {
  ageBandFor,
  ageFromProfile,
  ageOn,
  birthYears,
  gateFor,
  isFutureBirth,
  parseAgeResult,
  parseAgeStatus,
  refusalAction,
} from '../logic';

const at = (y: number, m: number, d: number) => new Date(y, m - 1, d, 12);
const age = (band: AgeStatus['band'], source: AgeStatus['source'] = 'server'): AgeStatus => ({ band, source });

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

describe('server payloads', () => {
  it('reads age fields from the profile row only when it has them', () => {
    expect(ageFromProfile({ id: 'x' })).toBeNull();
    expect(ageFromProfile(null)).toBeNull();
    expect(ageFromProfile({ age_band: null })).toEqual({ band: null, source: 'server' });
    expect(ageFromProfile({ age_band: 'teen' })).toEqual({ band: 'teen', source: 'server' });
  });

  it('parses get_safety_prefs and complete_age_and_terms', () => {
    expect(parseAgeStatus({ age_band: 'adult', filter_language: true })).toEqual({ band: 'adult', source: 'server' });
    expect(parseAgeStatus(null)).toEqual({ band: null, source: 'server' });
    expect(parseAgeResult({ age_band: 'teen', saved: false })).toEqual({ band: 'teen', saved: false });
    expect(parseAgeResult(null)).toBeNull();
  });
});

describe('under-13 refusal on this phone', () => {
  const at = Date.parse('2026-12-25T10:00:00Z');
  const refusal = { at, uid: 'child' };
  const hour = 3600_000;
  const account = (uid: string, createdAt: string, hasProfile = false) => ({ uid, createdAt, hasProfile });

  it('deletes only the refused account; any other is just held back for a day', () => {
    expect(refusalAction(refusal, account('child', '2026-12-25T09:00:00Z'), at + 100 * hour)).toBe('delete');
    // A different, brand-new account on the same phone is never deleted.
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
