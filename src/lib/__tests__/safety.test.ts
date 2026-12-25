import {
  effectiveSafety,
  getSafetySnapshot,
  parseSafetyPrefs,
  revealSensitive,
  sensitiveCover,
  setFilterWords,
  setSafetyAccount,
  setSavedSafety,
} from '../safety';

const row = { filter_language: false, show_sensitive: true, dm_policy: 'everyone', age_band: 'adult' };

describe('preferences', () => {
  it('parses get_safety_prefs', () => {
    expect(parseSafetyPrefs(row)).toEqual({ filterLanguage: false, showSensitive: true, dmPolicy: 'everyone', band: 'adult' });
    expect(parseSafetyPrefs([JSON.stringify(row)])).toMatchObject({ band: 'adult' });
    expect(parseSafetyPrefs({ filter_language: true, age_band: 'teen' })).toMatchObject({ dmPolicy: 'friends', showSensitive: false });
    expect(parseSafetyPrefs(null)).toBeNull();
    expect(parseSafetyPrefs({})).toBeNull();
  });

  it('defaults to filtered and covered; teens start with friends-only messages', () => {
    expect(effectiveSafety(null, 'adult')).toMatchObject({ filterLanguage: true, showSensitive: false, dmPolicy: 'everyone', sensitiveLocked: false });
    expect(effectiveSafety(null, 'teen')).toMatchObject({ dmPolicy: 'friends', sensitiveLocked: true });
    expect(effectiveSafety(null, null)).toMatchObject({ dmPolicy: 'friends', sensitiveLocked: true });
  });

  it('never shows sensitive content to a teen, whatever was saved', () => {
    const saved = parseSafetyPrefs({ ...row, age_band: 'teen' });
    expect(effectiveSafety(saved, 'teen')).toMatchObject({ showSensitive: false, sensitiveLocked: true });
  });
});

describe('sensitive cover', () => {
  const base = { isSensitive: true, own: false, showSensitive: false, locked: false, revealed: false };

  it('covers until the viewer asks, unless they chose to always see it', () => {
    expect(sensitiveCover(base)).toBe('covered');
    expect(sensitiveCover({ ...base, revealed: true })).toBe('shown');
    expect(sensitiveCover({ ...base, showSensitive: true })).toBe('shown');
  });

  it('stays covered for teens and never covers ordinary or own content', () => {
    expect(sensitiveCover({ ...base, locked: true, revealed: true })).toBe('locked');
    expect(sensitiveCover({ ...base, isSensitive: false, locked: true })).toBe('shown');
    expect(sensitiveCover({ ...base, own: true })).toBe('shown');
  });
});

describe('store', () => {
  it('starts each account from the defaults and ignores late answers for another one', () => {
    setSafetyAccount('a', 'adult');
    setSavedSafety('a', parseSafetyPrefs(row));
    revealSensitive('clip');
    expect(getSafetySnapshot().safety.filterLanguage).toBe(false);

    setSafetyAccount('b', 'teen');
    setSavedSafety('a', parseSafetyPrefs(row));
    expect(getSafetySnapshot().safety).toMatchObject({ filterLanguage: true, sensitiveLocked: true });
    expect(getSafetySnapshot().revealed.size).toBe(0);
  });

  it('adds the server word list on top of the bundled one', () => {
    setFilterWords(['noob']);
    expect(getSafetySnapshot().mask('noob shit')).toBe('n*** s***');
    setFilterWords([]);
    expect(getSafetySnapshot().mask('noob shit')).toBe('noob s***');
  });
});
