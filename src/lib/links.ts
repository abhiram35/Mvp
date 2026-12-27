import { Linking } from 'react-native';
import { Alert } from './dialog';

/**
 * Vinq's community Discord server (suggestions, bugs, announcements).
 * To change it, set EXPO_PUBLIC_DISCORD_INVITE in .env / EAS environment variables and ship an
 * update (`eas update`) — no new store build needed.
 */
export const DISCORD_INVITE_URL = process.env.EXPO_PUBLIC_DISCORD_INVITE || 'https://discord.gg/sQa6fnPhw';

/** Only real Discord invite links are opened. */
export function isDiscordInvite(url: string): boolean {
  return /^https:\/\/(discord\.gg|discord\.com\/invite)\/[A-Za-z0-9-]{2,32}\/?$/.test(url);
}

/** Opens the Vinq Discord in the Discord app (or the browser if it isn't installed). */
export async function openDiscord(): Promise<void> {
  if (!isDiscordInvite(DISCORD_INVITE_URL)) {
    Alert.alert('Discord link unavailable', 'Please try again later.');
    return;
  }
  if (!(await safeOpenUrl(DISCORD_INVITE_URL))) {
    Alert.alert("Couldn't open Discord", `Join us at ${DISCORD_INVITE_URL.replace('https://', '')}`);
  }
}

// ── External URLs ───────────────────────────────────────────────────────────

const MAX_URL_LENGTH = 2000;

/**
 * True for a plain https URL with a real host and no embedded credentials. Rejects http:, javascript:,
 * data:, file:, intent:, custom app schemes and anything with control characters or spaces.
 * Pass `hosts` to additionally require the host to equal / be a subdomain of one of them.
 */
export function isSafeExternalUrl(url: unknown, hosts?: readonly string[]): url is string {
  if (typeof url !== 'string' || url.length === 0 || url.length > MAX_URL_LENGTH) return false;
  if (/[\u0000-\u0020\u007f\\]/.test(url)) return false;
  const m = /^https:\/\/([^/?#]*)([/?#].*)?$/i.exec(url);
  if (!m) return false;
  const authority = m[1] ?? '';
  if (authority.includes('@')) return false; // https://trusted.com@evil.com
  const host = authority.replace(/:\d{1,5}$/, '').toLowerCase();
  if (!/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/.test(host)) return false;
  if (hosts && !hosts.some((h) => host === h || host.endsWith(`.${h}`))) return false;
  return true;
}

/**
 * The only way the app should open a URL it did not write itself (clip links, stream links, Steam
 * profiles, user-supplied URLs). Opens https URLs only; returns false (never throws) otherwise.
 */
export async function safeOpenUrl(url: unknown, options: { hosts?: readonly string[] } = {}): Promise<boolean> {
  if (!isSafeExternalUrl(url, options.hosts)) return false;
  try {
    await Linking.openURL(url);
    return true;
  } catch {
    return false;
  }
}

// ── Internal deep links ─────────────────────────────────────────────────────

const SEGMENT = '[A-Za-z0-9_-]{1,64}';
/** Every route a deep link / notification may navigate to. Anything else is rejected. */
const INTERNAL_ROUTES: readonly RegExp[] = [
  '/',
  '/play',
  '/duo',
  '/lobby',
  '/squad',
  '/community',
  '/clips',
  '/profile',
  '/chats',
  '/friends',
  '/notifications',
  '/lfg',
  '/scrims',
  '/teams',
  '/moderation',
  '/feedback',
  '/steam-linked',
  '/settings/theme',
  '/settings/blocked',
  '/settings/notifications',
  '/settings/edit-profile',
  `/clips/${SEGMENT}`,
  `/lfg/${SEGMENT}`,
  `/chat/${SEGMENT}`,
  `/community/${SEGMENT}`,
  `/user/${SEGMENT}`,
  `/scrims/${SEGMENT}`,
  `/teams/${SEGMENT}`,
  `/tournaments/${SEGMENT}`,
  `/tournaments/match/${SEGMENT}`,
].map((p) => new RegExp(`^${p}$`));

/** Query params that internal routes read; all values must be short and plain. */
const ALLOWED_QUERY_KEYS = new Set(['tab', 'kind', 'type', 'id', 'edit', 'steam', 'code', 'reason', 'email', 'section']);
const QUERY_VALUE_RE = /^[A-Za-z0-9_.@+-]{1,200}$/;

/**
 * Turns an untrusted deep link into a safe in-app path, or null. Accepts "/clips/abc?tab=x" and
 * "vinq://clips/abc" (also exp:// / exps:// in dev). Rejects other schemes, external URLs, "//host",
 * backslashes, "..", unknown routes and unexpected query params.
 */
export function parseInternalRoute(input: unknown): string | null {
  if (typeof input !== 'string' || input.length === 0 || input.length > 500) return null;
  if (/[\u0000-\u0020\u007f\\]/.test(input)) return null;
  let rest = input;
  const scheme = /^([A-Za-z][A-Za-z0-9+.-]*):\/\//.exec(rest);
  if (scheme) {
    const name = (scheme[1] ?? '').toLowerCase();
    if (name !== 'vinq') return null; // exp:// carries a dev-server host, so it is not routable here
    rest = '/' + rest.slice(scheme[0].length);
  } else if (!rest.startsWith('/') || rest.startsWith('//')) {
    return null;
  }
  const hashAt = rest.indexOf('#');
  if (hashAt >= 0) rest = rest.slice(0, hashAt);
  const qAt = rest.indexOf('?');
  const path = (qAt >= 0 ? rest.slice(0, qAt) : rest).replace(/\/+$/, '') || '/';
  if (!INTERNAL_ROUTES.some((re) => re.test(path))) return null;
  if (qAt < 0) return path;
  const query: string[] = [];
  for (const pair of rest.slice(qAt + 1).split('&')) {
    if (!pair) continue;
    const [k = '', v = ''] = pair.split('=');
    if (!ALLOWED_QUERY_KEYS.has(k) || !QUERY_VALUE_RE.test(v)) return null;
    query.push(`${k}=${v}`);
  }
  return query.length > 0 ? `${path}?${query.join('&')}` : path;
}
