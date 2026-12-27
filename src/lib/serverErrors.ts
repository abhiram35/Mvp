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

// ── Plain messages for everything else ──────────────────────────────────────
export const NETWORK_MESSAGE = "Can't reach Vinq. Check your internet and try again.";
export const GENERIC_MESSAGE = 'Something went wrong. Please try again.';
export const EVENTS_OFF_MESSAGE = "Event posts aren't switched on yet. Post it as a take for now.";

/** The server can't take uploaded clips yet (migration 0033 not applied). */
export function isClipUploadOffError(err: unknown): boolean {
  const { code, text } = fields(err);
  return /bucket not found/.test(text) || ((code === 'PGRST202' || code === '42883') && text.includes('post_upload_clip'));
}

/** The server doesn't take Event posts yet (its post-type rule predates them). */
export function isEventsOffError(err: unknown): boolean {
  const { code, text } = fields(err);
  return code === '23514' && text.includes('community_posts_kind_check');
}

/** Database / storage / programming words that must never reach a player. */
const TECHNICAL =
  /\b(relation|column|function|schema|constraint|violates|syntax|null value|invalid input|duplicate key|operator|pgrst|postgres|sql|jwt|uuid|jsonb?|bucket|rpc|undefined|exception|cannot read|is not a function|unexpected token|row-level|errcode)\b/i;

function fields(err: unknown) {
  if (typeof err === 'string') return { code: '', message: err, name: '', status: NaN, text: err.toLowerCase() };
  const e = (err && typeof err === 'object' ? err : {}) as Record<string, unknown>;
  const str = (v: unknown) => (typeof v === 'string' ? v : '');
  const message = str(e.message);
  const code = str(e.code);
  const status = Number(e.status ?? e.statusCode);
  const text = [code, message, str(e.details), str(e.hint), str(e.error)].join('\n').toLowerCase();
  return { code, message, name: str(e.name), status, text };
}

/**
 * A short, plain sentence for any error: known backend codes first, then network, storage,
 * session and common database failures. A message is passed through only when it already reads
 * like something written for players (our own refusals, auth messages); anything technical
 * becomes "Something went wrong. Please try again."
 */
export function plainErrorMessage(err: unknown): string {
  const known = friendlyServerCode(err);
  if (known) return known;
  const { code, message, name, status, text } = fields(err);

  // Database codes first: a statement timeout is not a network problem.
  switch (code) {
    case '23505':
      return 'That already exists.';
    case '23503':
      return 'This was deleted or is no longer available.';
    case '23514':
      return /community_posts_kind_check/.test(text) ? EVENTS_OFF_MESSAGE : "Some of that isn't allowed. Check it and try again.";
    case '22001':
      return "That's too long. Shorten it and try again.";
    case '23502':
      return 'Something is missing. Fill everything in and try again.';
    case 'PGRST202':
    case 'PGRST205':
    case '42883':
    case '42P01':
      return 'This part of Vinq is being updated. Try again later.';
    case 'PGRST116':
      return 'Not found. It may have been deleted.';
    case '57014':
      return 'That took too long. Try again.';
    case '40001':
    case '40P01':
      return GENERIC_MESSAGE;
  }
  if (
    name === 'AbortError' ||
    /network request failed|failed to fetch|fetch failed|networkerror|network error|load failed|timed out|timeout|internet connection appears to be offline|enotfound|econn/.test(text)
  ) {
    return NETWORK_MESSAGE;
  }
  if (/bucket not found/.test(text)) return "Uploads aren't switched on yet. Try again later.";
  if (status === 413 || /exceeded the maximum allowed size|payload too large|entity too large/.test(text)) {
    return 'That image is too big. Pick one under 4 MB.';
  }
  if (/mime type|invalid_mime_type/.test(text)) return 'Only JPEG, PNG or WebP images work.';
  if (status === 401 || /jwt expired|invalid jwt|invalid refresh token|auth session missing/.test(text)) {
    return 'Your session ran out. Sign in again.';
  }
  if (status === 429 || /too many requests|over_.*_rate_limit/.test(text)) return RATE_LIMITED_MESSAGE;

  if (Number.isFinite(status) && status >= 500) return 'Vinq is having trouble right now. Try again in a moment.';
  if (message && message.length <= 160 && !TECHNICAL.test(message)) return message;
  return GENERIC_MESSAGE;
}
