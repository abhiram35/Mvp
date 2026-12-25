// Friendly copy for the backend's machine-readable refusal codes. No Supabase / React,
// so it is unit-tested and shared by lib/supabase.ts `errorMessage` and the feature mappers.

import { t, type TranslationKey } from './i18n';

export const RATE_LIMITED_MESSAGE = 'Slow down a bit — try again in a few minutes.';
export const BLOCKED_CONTENT_MESSAGE = 'That message breaks our community rules. Keep it friendly.';

/** Translated when read, so they follow the app language (codes: migration 0021). */
const TRANSLATED: readonly { code: string; key: CodeKey }[] = [
  { code: 'age_required', key: 'age.error.ageRequired' },
  { code: 'under_13', key: 'age.error.under13' },
  { code: 'birth_month_locked', key: 'age.error.locked' },
  { code: 'invalid_birth_date', key: 'age.error.invalidDate' },
  { code: 'invalid_terms_version', key: 'age.error.appOutdated' },
  { code: 'rate_limited', key: 'age.error.rateLimited' },
  { code: 'dm_not_allowed', key: 'safety.error.dmNotAllowed' },
  { code: 'not_allowed_for_teens', key: 'safety.error.teenLocked' },
];

type CodeKey = Extract<
  TranslationKey,
  | 'age.error.ageRequired'
  | 'age.error.under13'
  | 'age.error.locked'
  | 'age.error.invalidDate'
  | 'age.error.appOutdated'
  | 'age.error.rateLimited'
  | 'safety.error.dmNotAllowed'
  | 'safety.error.teenLocked'
>;

const KNOWN: readonly { code: string; message: () => string }[] = [
  { code: 'blocked_content', message: () => BLOCKED_CONTENT_MESSAGE },
  ...TRANSLATED.map(({ code, key }) => ({ code, message: () => t(key) })),
];

/**
 * The player-facing message for a known backend code, or null. The code can arrive as the error
 * `message` (`raise exception 'rate_limited'`), `code`, `hint` or `details`, with or without
 * extra text around it, so each field is scanned for the whole token.
 */
export function friendlyServerCode(err: unknown): string | null {
  if (!err) return null;
  const parts: string[] = [];
  if (typeof err === 'string') parts.push(err);
  else if (typeof err === 'object') {
    const e = err as { code?: unknown; message?: unknown; hint?: unknown; details?: unknown };
    for (const v of [e.code, e.message, e.hint, e.details]) if (typeof v === 'string') parts.push(v);
  }
  const text = parts.join('\n').toLowerCase();
  if (!text) return null;
  for (const { code, message } of KNOWN) {
    if (new RegExp(`(^|[^a-z0-9_])${code}($|[^a-z0-9_])`).test(text)) return message();
  }
  return null;
}
