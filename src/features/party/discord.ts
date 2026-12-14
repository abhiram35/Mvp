// Discord one-tap helpers (pure, no React Native): validate / extract invite links.
// Only https://discord.gg/<code> and https://discord.com/invite/<code> are ever accepted or opened.

/** Invite codes are alphanumeric (plus - and _), 2–32 chars (vanity codes can be short). */
const CODE = '[A-Za-z0-9_-]{2,32}';
const STRICT = new RegExp(`^https://(?:discord\\.gg/|discord\\.com/invite/)(${CODE})/?$`, 'i');
const IN_TEXT = new RegExp(`https://(?:discord\\.gg/|discord\\.com/invite/)(${CODE})(?![A-Za-z0-9_-])/?`, 'i');

export const DISCORD_LINK_MAX = 100;

export type DiscordLinkCheck = { ok: true; url: string; code: string } | { ok: false; error: string };

/**
 * Validates a pasted invite. Accepts surrounding whitespace; returns the canonical
 * `https://discord.gg/<code>` link. Rejects http, other hosts, extra paths, queries and spaces.
 * An empty value is `ok: false` with no hint; callers treat "" as "clear the link".
 */
export function validateDiscordInvite(input: string | null | undefined): DiscordLinkCheck {
  const raw = (input ?? '').trim();
  if (!raw) return { ok: false, error: 'Paste a Discord invite link.' };
  if (raw.length > DISCORD_LINK_MAX || /\s/.test(raw)) return { ok: false, error: 'That does not look like one invite link.' };
  if (/^http:\/\//i.test(raw)) return { ok: false, error: 'Use a secure https:// link.' };
  const m = STRICT.exec(raw);
  if (!m) return { ok: false, error: 'Use https://discord.gg/<code> or https://discord.com/invite/<code>.' };
  return { ok: true, url: `https://discord.gg/${m[1]}`, code: m[1] };
}

/** The first valid invite link inside free text (a bio, lobby description or scrim notes), or null. */
export function extractDiscordInvite(text: string | null | undefined): string | null {
  if (!text) return null;
  const m = IN_TEXT.exec(text);
  return m ? `https://discord.gg/${m[1]}` : null;
}

/** `text` without its Discord invite link (shown separately as a button), tidied. */
export function stripDiscordInvite(text: string | null | undefined): string {
  if (!text) return '';
  return text
    .replace(new RegExp(IN_TEXT.source, 'ig'), '')
    .replace(/(?:^|\n)\s*Discord:?\s*(?=\n|$)/gi, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Appends "Discord: <link>" to a description, trimming the text so it still fits `max`. */
export function withDiscordInvite(description: string, invite: string | null, max: number): string {
  const base = description.trim();
  if (!invite) return base.slice(0, max);
  const tail = `${base ? '\n\n' : ''}Discord: ${invite}`;
  return `${base.slice(0, Math.max(0, max - tail.length)).trimEnd()}${tail}`.slice(0, max);
}

/** True when `url` is something we may hand to Linking.openURL: a validated Discord invite. */
export function isOpenableDiscordUrl(url: string | null | undefined): url is string {
  return validateDiscordInvite(url).ok;
}
