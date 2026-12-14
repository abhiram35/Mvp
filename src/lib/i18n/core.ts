// Pure i18n core (no React, no storage): types, interpolation, language resolution.
// Tested in __tests__/i18n.test.ts. The store + hooks live in ./index.ts.
import type { en } from './en';

/** Languages the app ships. Add a dictionary file + an entry here to add one. */
export const APP_LANGUAGES = ['en', 'hi'] as const;
export type AppLanguage = (typeof APP_LANGUAGES)[number];
export const DEFAULT_LANGUAGE: AppLanguage = 'en';

/** What the language picker shows: each language in its own script. */
export const LANGUAGE_NAMES: Record<AppLanguage, string> = { en: 'English', hi: 'हिन्दी' };

/** Every translation key, taken from the English dictionary. */
export type TranslationKey = keyof typeof en;

/** Another language's dictionary: a missing key is a compile error. */
export type Dictionary = Record<TranslationKey, string>;

/** "{a} and {b}" -> "a" | "b" */
type Placeholders<S extends string> = S extends `${string}{${infer P}}${infer Rest}` ? P | Placeholders<Rest> : never;

export type TranslationVars = Record<string, string | number>;

/** The variables a key needs, read from its English text (empty tuple when it has none). */
export type ArgsFor<K extends TranslationKey> = [Placeholders<(typeof en)[K]>] extends [never]
  ? []
  : [vars: Record<Placeholders<(typeof en)[K]>, string | number>];

export type TFunction = <K extends TranslationKey>(key: K, ...args: ArgsFor<K>) => string;

/** Replaces {name} with vars.name. An unknown placeholder is left as written (visible in QA, never a crash). */
export function interpolate(template: string, vars?: Record<string, string | number> | undefined): string {
  if (!vars) return template;
  return template.replace(/\{([A-Za-z0-9_]+)\}/g, (whole, name: string) => (Object.prototype.hasOwnProperty.call(vars, name) ? String(vars[name]) : whole));
}

/** Placeholder names used by a string, in order of first appearance. */
export function placeholdersOf(template: string): string[] {
  const out: string[] = [];
  for (const m of template.matchAll(/\{([A-Za-z0-9_]+)\}/g)) {
    const name = m[1];
    if (name && !out.includes(name)) out.push(name);
  }
  return out;
}

/** "hi-IN" / "hi_IN" / "HI" -> 'hi'; anything unsupported or empty -> English. */
export function resolveLanguage(locale: string | null | undefined): AppLanguage {
  const base = (locale ?? '').trim().toLowerCase().split(/[-_]/)[0];
  return (APP_LANGUAGES as readonly string[]).includes(base ?? '') ? (base as AppLanguage) : DEFAULT_LANGUAGE;
}

export function isAppLanguage(v: unknown): v is AppLanguage {
  return typeof v === 'string' && (APP_LANGUAGES as readonly string[]).includes(v);
}

/** Device locale without expo-localization: Hermes ships Intl. Falls back to English if it is missing. */
export function deviceLocale(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().locale || DEFAULT_LANGUAGE;
  } catch {
    return DEFAULT_LANGUAGE;
  }
}

/**
 * Looks `key` up in `dict` (falling back to `fallback`, then to the key itself so a gap is
 * visible rather than blank) and fills in the variables.
 */
export function translate(
  dict: Partial<Record<string, string>>,
  fallback: Partial<Record<string, string>>,
  key: string,
  vars?: Record<string, string | number>,
): string {
  return interpolate(dict[key] ?? fallback[key] ?? key, vars);
}

/** Devanagari block (plus the extended and Vedic ranges). */
const DEVANAGARI = /[ऀ-ॿ꣠-ꣿ᳐-᳿]/;

export function hasDevanagari(text: string): boolean {
  return DEVANAGARI.test(text);
}

/**
 * Text style tweaks for scripts that join letters. Letter-spacing pulls apart Devanagari
 * conjuncts (and the shirorekha line), uppercase transforms are meaningless, and the glyphs are
 * taller than Latin ones, so line height needs air. Spread this last on any themed heading/label.
 */
export function scriptTextStyle(lang: AppLanguage, fontSize: number): { letterSpacing?: number; textTransform?: 'none'; lineHeight?: number } {
  if (lang !== 'hi') return {};
  return { letterSpacing: 0, textTransform: 'none', lineHeight: Math.round(fontSize * 1.45) };
}
