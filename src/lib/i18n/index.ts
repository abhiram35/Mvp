// Tiny typed i18n (no dependency). See docs/I18N.md.
//
//   const t = useT();             // in components; re-renders when the language changes
//   t('tab.play')                 // 'Play' | 'खेलो'
//   t('party.fail.remove', { name })   // placeholders are type-checked
//   t(...)                        // from non-React code: import { t } from '../lib/i18n'
//   await setLanguage('hi')       // Settings: a language, or 'system' to follow the device
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useMemo, useSyncExternalStore } from 'react';
import { en } from './en';
import { hi } from './hi';
import {
  DEFAULT_LANGUAGE,
  deviceLocale,
  isAppLanguage,
  resolveLanguage,
  translate,
  type AppLanguage,
  type Dictionary,
  type TFunction,
} from './core';

export * from './core';

const DICTIONARIES: Record<AppLanguage, Dictionary> = { en, hi };

export const LANGUAGE_STORAGE_KEY = 'vinq.language';

/** What the player chose: a language, or 'system' (follow the device). */
export type LanguagePreference = AppLanguage | 'system';

// ── Store ───────────────────────────────────────────────────────────────────
let preference: LanguagePreference = 'system';
let current: AppLanguage = resolveLanguage(deviceLocale());
let ready = false;
let loading: Promise<void> | null = null;
const listeners = new Set<() => void>();

function emit() {
  listeners.forEach((l) => l());
}

function apply(pref: LanguagePreference) {
  preference = pref;
  current = pref === 'system' ? resolveLanguage(deviceLocale()) : pref;
}

/** Reads the saved choice once (called from the root layout). Safe to call again. */
export function initI18n(): Promise<void> {
  loading ??= (async () => {
    try {
      const saved = await AsyncStorage.getItem(LANGUAGE_STORAGE_KEY);
      if (isAppLanguage(saved)) apply(saved);
    } catch {
      // storage unavailable: stay on the device language
    } finally {
      ready = true;
      emit();
    }
  })();
  return loading;
}

/**
 * Switches the app language now (in memory, every `useT()` re-renders) and remembers it.
 * 'system' clears the saved choice and follows the device locale again.
 */
export async function setLanguage(next: LanguagePreference): Promise<void> {
  if (next !== 'system' && !isAppLanguage(next)) return;
  apply(next);
  ready = true;
  emit();
  try {
    if (next === 'system') await AsyncStorage.removeItem(LANGUAGE_STORAGE_KEY);
    else await AsyncStorage.setItem(LANGUAGE_STORAGE_KEY, next);
  } catch {
    // the switch still applies for this session
  }
}

export const getLanguage = (): AppLanguage => current;
export const getLanguagePreference = (): LanguagePreference => preference;

/** Test hook: back to the device language, as on a fresh launch. */
export function resetI18nForTests(): void {
  apply('system');
  ready = false;
  loading = null;
  emit();
}

const subscribe = (cb: () => void) => {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
};

// ── Translating ─────────────────────────────────────────────────────────────
/** Translate with the current language. Missing keys fall back to English, then to the key. */
export const t: TFunction = ((key: string, vars?: Record<string, string | number>) => translate(DICTIONARIES[current], en, key, vars)) as TFunction;

/** Translate function bound to a language (for tests and for rendering a different language). */
export function translatorFor(lang: AppLanguage): TFunction {
  return ((key: string, vars?: Record<string, string | number>) => translate(DICTIONARIES[lang], en, key, vars)) as TFunction;
}

// ── Hooks ───────────────────────────────────────────────────────────────────
/** The active language; re-renders on change. */
export function useLanguage(): AppLanguage {
  return useSyncExternalStore(subscribe, getLanguage, () => DEFAULT_LANGUAGE);
}

/** The player's choice ('system' when following the device); for the settings picker. */
export function useLanguagePreference(): LanguagePreference {
  return useSyncExternalStore(subscribe, getLanguagePreference, () => 'system' as const);
}

/** False until the saved language has been read (the root layout waits so there is no flash). */
export function useI18nReady(): boolean {
  return useSyncExternalStore(subscribe, () => ready, () => true);
}

/** `t` for components. A new function identity per language so memoised children update. */
export function useT(): TFunction {
  const lang = useLanguage();
  return useMemo(() => translatorFor(lang), [lang]);
}
