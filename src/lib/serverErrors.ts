// Friendly copy for the backend's machine-readable refusal codes. No Supabase / React,
// so it is unit-tested and shared by lib/supabase.ts `errorMessage` and the feature mappers.

import { t, type TranslationKey } from './i18n';

export const RATE_LIMITED_MESSAGE = 'Slow down a bit — try again in a few minutes.';
export const BLOCKED_CONTENT_MESSAGE = 'That message breaks our community rules. Keep it friendly.';

/** Translated when read, so they follow the app language (age and consent codes: migration 0021). */
const TRANSLATED: readonly { code: string; key: AgeErrorKey }[] = [
  { code: 'age_required', key: 'age.error.ageRequired' },
  { code: 'consent_required', key: 'age.error.consentRequired' },
  { code: 'age_band_mismatch', key: 'age.error.bandMismatch' },
  { code: 'under_13', key: 'age.error.under13' },
  { code: 'invalid_code', key: 'parent.error.invalidCode' },
  { code: 'parent_account_too_new', key: 'parent.error.accountTooNew' },
  { code: 'email_not_confirmed', key: 'parent.error.emailNotConfirmed' },
  { code: 'adult_required', key: 'parent.error.notAdult' },
  { code: 'not_adult', key: 'parent.error.notAdult' },
  { code: 'cannot_approve_self', key: 'parent.error.self' },
  { code: 'child_limit', key: 'parent.error.tooMany' },
  { code: 'child_not_found', key: 'parent.error.childGone' },
  { code: 'already_approved', key: 'parent.error.alreadyApproved' },
  { code: 'birth_month_locked', key: 'age.error.locked' },
  { code: 'invalid_birth_date', key: 'age.error.invalidDate' },
  { code: 'invalid_terms_version', key: 'age.error.appOutdated' },
  { code: 'not_a_teen', key: 'parent.error.notTeen' },
  { code: 'rate_limited', key: 'age.error.rateLimited' },
];

type AgeErrorKey = Extract<
  TranslationKey,
  | 'age.error.ageRequired'
  | 'age.error.consentRequired'
  | 'age.error.bandMismatch'
  | 'age.error.under13'
  | 'age.error.locked'
  | 'age.error.invalidDate'
  | 'age.error.appOutdated'
  | 'age.error.rateLimited'
  | 'parent.error.notTeen'
  | 'parent.error.childGone'
  | 'parent.error.alreadyApproved'
  | 'parent.error.invalidCode'
  | 'parent.error.accountTooNew'
  | 'parent.error.emailNotConfirmed'
  | 'parent.error.notAdult'
  | 'parent.error.self'
  | 'parent.error.tooMany'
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
