// Friendly copy for the backend's machine-readable refusal codes. Pure (no Supabase / React),
// so it is unit-tested and shared by lib/supabase.ts `errorMessage` and the feature mappers.

export const RATE_LIMITED_MESSAGE = 'Slow down a bit — try again in a few minutes.';
export const BLOCKED_CONTENT_MESSAGE = 'That message breaks our community rules. Keep it friendly.';

const KNOWN: readonly { code: string; message: string }[] = [
  { code: 'rate_limited', message: RATE_LIMITED_MESSAGE },
  { code: 'blocked_content', message: BLOCKED_CONTENT_MESSAGE },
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
    if (new RegExp(`(^|[^a-z0-9_])${code}($|[^a-z0-9_])`).test(text)) return message;
  }
  return null;
}
