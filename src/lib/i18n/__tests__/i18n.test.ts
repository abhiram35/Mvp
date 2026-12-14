import AsyncStorage from '@react-native-async-storage/async-storage';
import { en } from '../en';
import { hi } from '../hi';
import {
  getLanguage,
  getLanguagePreference,
  initI18n,
  interpolate,
  LANGUAGE_STORAGE_KEY,
  placeholdersOf,
  resetI18nForTests,
  resolveLanguage,
  scriptTextStyle,
  setLanguage,
  t,
  translate,
  translatorFor,
  hasDevanagari,
} from '..';

const enKeys = Object.keys(en).sort();
const hiKeys = Object.keys(hi).sort();

beforeEach(async () => {
  await AsyncStorage.clear();
  resetI18nForTests();
});

describe('dictionaries', () => {
  it('hi defines exactly the keys of en', () => {
    expect(hiKeys).toEqual(enKeys);
  });

  it('every translation is a non-empty string', () => {
    for (const k of enKeys) {
      expect((en as Record<string, string>)[k]?.trim()).toBeTruthy();
      expect((hi as Record<string, string>)[k]?.trim()).toBeTruthy();
    }
  });

  it('hi uses the same {placeholders} as en, except where a language drops an optional one', () => {
    const problems: string[] = [];
    for (const k of enKeys) {
      const a = placeholdersOf((en as Record<string, string>)[k] ?? '').sort();
      const b = placeholdersOf((hi as Record<string, string>)[k] ?? '').sort();
      // en may carry a placeholder hi does not need (tab.community: hi ignores the theme word)
      const missing = b.filter((p) => !a.includes(p));
      if (missing.length > 0) problems.push(`${k}: hi uses {${missing.join('}, {')}} which en does not define`);
      const dropped = a.filter((p) => !b.includes(p));
      if (dropped.length > 0 && k !== 'tab.community') problems.push(`${k}: hi drops {${dropped.join('}, {')}}`);
    }
    expect(problems).toEqual([]);
  });

  it('keeps game terms in English and writes the rest in Devanagari', () => {
    expect(hi['play.section.duo']).toBe('Duo');
    expect(hi['play.section.lobby']).toBe('Lobby');
    expect(hi['compete.scrims']).toBe('Scrims');
    expect(hi['tab.clips']).toBe('Clips');
    for (const k of ['tab.play', 'tab.me', 'play.section.compete', 'party.leave', 'duo.emptyTitle'] as const) {
      expect(hasDevanagari(hi[k])).toBe(true);
    }
  });
});

describe('interpolate / translate', () => {
  it('fills {vars}, numbers included, repeated or not', () => {
    expect(interpolate('Party {n}/{max}', { n: 2, max: 5 })).toBe('Party 2/5');
    expect(interpolate('{a} and {a}', { a: 'x' })).toBe('x and x');
    expect(interpolate('plain')).toBe('plain');
  });

  it('leaves an unknown placeholder visible instead of crashing', () => {
    expect(interpolate('Hi {name}', {})).toBe('Hi {name}');
    expect(interpolate('Hi {name}', { other: 'x' })).toBe('Hi {name}');
  });

  it('does not treat "$&" or regex characters in values specially', () => {
    expect(interpolate('Hi {name}', { name: '$& $1 (x)' })).toBe('Hi $& $1 (x)');
  });

  it('falls back to English, then to the key', () => {
    expect(translate({}, { k: 'English {x}' }, 'k', { x: 1 })).toBe('English 1');
    expect(translate({}, {}, 'missing.key')).toBe('missing.key');
    expect(translate({ k: 'हिन्दी' }, { k: 'English' }, 'k')).toBe('हिन्दी');
  });

  it('translates real keys in both languages', () => {
    expect(translatorFor('en')('party.fail.remove', { name: 'Ava' })).toBe("Couldn't remove Ava");
    expect(translatorFor('hi')('party.fail.remove', { name: 'Ava' })).toBe('Ava को हटा नहीं पाए');
    expect(translatorFor('hi')('lobby.partyTitle', { squad: 'clan', n: 3, max: 5 })).toBe('आपकी clan · 3/5');
  });
});

describe('language selection', () => {
  it('maps device locales to a supported language', () => {
    expect(resolveLanguage('hi-IN')).toBe('hi');
    expect(resolveLanguage('hi_IN')).toBe('hi');
    expect(resolveLanguage('HI')).toBe('hi');
    expect(resolveLanguage('en-GB')).toBe('en');
    expect(resolveLanguage('ta-IN')).toBe('en');
    expect(resolveLanguage('')).toBe('en');
    expect(resolveLanguage(undefined)).toBe('en');
  });

  it('setLanguage switches t() at once and persists the choice', async () => {
    await setLanguage('hi');
    expect(getLanguage()).toBe('hi');
    expect(t('tab.me')).toBe('मैं');
    expect(await AsyncStorage.getItem(LANGUAGE_STORAGE_KEY)).toBe('hi');
    await setLanguage('en');
    expect(t('tab.me')).toBe('Me');
  });

  it("'system' clears the saved choice", async () => {
    await setLanguage('hi');
    await setLanguage('system');
    expect(getLanguagePreference()).toBe('system');
    expect(await AsyncStorage.getItem(LANGUAGE_STORAGE_KEY)).toBeNull();
  });

  it('initI18n restores the saved language and ignores junk', async () => {
    await AsyncStorage.setItem(LANGUAGE_STORAGE_KEY, 'hi');
    await initI18n();
    expect(getLanguage()).toBe('hi');
    resetI18nForTests();
    await AsyncStorage.setItem(LANGUAGE_STORAGE_KEY, 'klingon');
    await initI18n();
    expect(getLanguagePreference()).toBe('system');
  });

  it('ignores an unsupported language passed to setLanguage', async () => {
    await setLanguage('en');
    await setLanguage('xx' as never);
    expect(getLanguage()).toBe('en');
  });
});

describe('scriptTextStyle', () => {
  it('only changes Hindi: no letter-spacing (it breaks conjuncts), taller lines', () => {
    expect(scriptTextStyle('en', 16)).toEqual({});
    expect(scriptTextStyle('hi', 20)).toEqual({ letterSpacing: 0, textTransform: 'none', lineHeight: 29 });
  });
});
