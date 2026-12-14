// Pure helpers for social sign-in: which providers are on, and what the OAuth redirect may contain.
// No React Native imports, so everything here is unit tested.

export type SocialProvider = 'discord' | 'google' | 'apple';

export const SOCIAL_PROVIDERS: readonly SocialProvider[] = ['discord', 'google', 'apple'];

/** Path of the OAuth redirect inside the app: vinq://auth/callback. */
export const AUTH_CALLBACK_PATH = 'auth/callback';

/** The only redirect a production build ever uses. Dev clients may add their own (see parseAuthCallback). */
export const CANONICAL_AUTH_CALLBACK = `vinq://${AUTH_CALLBACK_PATH}`;

/**
 * Providers switched on through EXPO_PUBLIC_AUTH_PROVIDERS (a comma list such as "discord,google,apple").
 * Unknown names are ignored, order is kept, duplicates dropped. Empty / unset = none.
 */
export function parseAuthProviders(raw: string | undefined | null): SocialProvider[] {
  const out: SocialProvider[] = [];
  for (const part of (raw ?? '').split(',')) {
    const name = part.trim().toLowerCase();
    if ((SOCIAL_PROVIDERS as readonly string[]).includes(name) && !out.includes(name as SocialProvider)) out.push(name as SocialProvider);
  }
  return out;
}

/** Enabled providers that make sense on this OS (Sign in with Apple is iOS only). */
export function visibleProviders(enabled: readonly SocialProvider[], os: string): SocialProvider[] {
  return enabled.filter((p) => p !== 'apple' || os === 'ios');
}

export type AuthCallbackResult = { kind: 'code'; code: string } | { kind: 'error'; message: string };

const MAX_URL_LENGTH = 2000;
const CODE_RE = /^[A-Za-z0-9._~-]{8,512}$/;
const GENERIC_ERROR = 'Sign-in was cancelled or failed. Please try again.';
const OAUTH_ERROR_MESSAGES: Readonly<Record<string, string>> = {
  access_denied: 'Sign-in was cancelled. Please try again.',
  server_error: 'The sign-in service had a problem. Please try again in a moment.',
  temporarily_unavailable: 'The sign-in service is busy. Please try again in a moment.',
};

function safeDecode(v: string): string {
  try {
    return decodeURIComponent(v.replace(/\+/g, ' '));
  } catch {
    return '';
  }
}

function paramsOf(part: string): Map<string, string> {
  const map = new Map<string, string>();
  for (const pair of part.split('&')) {
    if (!pair) continue;
    const eq = pair.indexOf('=');
    const key = safeDecode(eq < 0 ? pair : pair.slice(0, eq));
    if (key && !map.has(key)) map.set(key, safeDecode(eq < 0 ? '' : pair.slice(eq + 1)));
  }
  return map;
}

const norm = (u: string) => u.toLowerCase().replace(/\/+$/, '');

/**
 * Validates an OAuth redirect URL and pulls out what the app may use.
 *
 * Accepted: exactly `vinq://auth/callback` (query and fragment allowed), or exactly one of
 * `extraAllowed` (the dev client / Expo Go redirect that Linking.createURL returns at runtime).
 * Anything else (other scheme, other host or path, a longer path, "vinq://auth/callback/../x",
 * credentials, whitespace) gives null. From a valid URL only `code` (PKCE) or `error` is read; an
 * access token in the fragment (implicit flow) is deliberately ignored.
 */
export function parseAuthCallback(input: unknown, extraAllowed: readonly string[] = []): AuthCallbackResult | null {
  if (typeof input !== 'string' || input.length === 0 || input.length > MAX_URL_LENGTH) return null;
  if (/[\u0000- \u007f\\]/.test(input)) return null;
  const hashAt = input.indexOf('#');
  const beforeHash = hashAt >= 0 ? input.slice(0, hashAt) : input;
  const fragment = hashAt >= 0 ? input.slice(hashAt + 1) : '';
  const qAt = beforeHash.indexOf('?');
  const base = qAt >= 0 ? beforeHash.slice(0, qAt) : beforeHash;
  const query = qAt >= 0 ? beforeHash.slice(qAt + 1) : '';
  const allowed = [CANONICAL_AUTH_CALLBACK, ...extraAllowed].map(norm);
  if (!allowed.includes(norm(base))) return null;

  const q = paramsOf(query);
  const f = paramsOf(fragment);
  const error = q.get('error') ?? f.get('error');
  if (error !== undefined) {
    // Never show text from the link itself: anyone can craft vinq://auth/callback?error_description=…
    // and put their own words on a trusted Vinq screen. Known codes get fixed copy; the rest the generic one.
    return { kind: 'error', message: Object.prototype.hasOwnProperty.call(OAUTH_ERROR_MESSAGES, error) ? OAUTH_ERROR_MESSAGES[error]! : GENERIC_ERROR };
  }
  const code = q.get('code');
  if (code && CODE_RE.test(code)) return { kind: 'code', code };
  return null;
}

/** First name-ish value of an OAuth user's metadata ("full_name", "name", …), trimmed; '' when none. */
export function oauthDisplayName(meta: unknown): string {
  if (!meta || typeof meta !== 'object') return '';
  const m = meta as Record<string, unknown>;
  for (const key of ['full_name', 'name', 'user_name', 'preferred_username']) {
    const v = m[key];
    if (typeof v === 'string' && v.trim()) return v.trim().slice(0, 40);
  }
  return '';
}

/** A username suggestion ([a-z0-9_], 3-20 chars) from OAuth metadata, or '' when nothing usable. */
export function suggestUsername(meta: unknown): string {
  const name = oauthDisplayName(meta);
  const slug = name
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 20)
    .replace(/_+$/g, '');
  return slug.length >= 3 ? slug : '';
}
