import type { Game, GameCategory } from '../../lib/types';

/** Steam's store header image (460×215) for an app id, at the long-standing address. */
export function steamHeaderUrl(appid: number): string {
  return `https://cdn.cloudflare.steamstatic.com/steam/apps/${appid}/header.jpg`;
}

/**
 * Addresses to try, in order, for a Steam game's header art. Games released or re-uploaded
 * since 2024 often have no file at the old address; some still have one at the newer one.
 * Brand-new games only have a hashed file name, which `resolveSteamHeader` looks up.
 */
export function steamArtCandidates(appid: number): string[] {
  return [
    steamHeaderUrl(appid),
    `https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${appid}/header.jpg`,
  ];
}

/** A Steam app id we will put in a URL. */
export function isSteamAppId(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value > 0 && value < 2 ** 31;
}

const STEAM_ASSET_RE = /^https:\/\/[a-z0-9-]+(?:\.[a-z0-9-]+)*\.steamstatic\.com\/[^\s"'<>\\`]+$/;

/** Only https images on Steam's own CDN are shown from a store lookup. */
export function isSteamAssetUrl(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 1000 && STEAM_ASSET_RE.test(value);
}

/** `header_image` from a store `appdetails` response for one app, if it's a Steam CDN image. */
export function pickHeaderImage(body: unknown, appid: number): string | null {
  if (!body || typeof body !== 'object') return null;
  const entry = (body as Record<string, unknown>)[String(appid)];
  if (!entry || typeof entry !== 'object' || (entry as { success?: unknown }).success !== true) return null;
  const data = (entry as { data?: unknown }).data;
  if (!data || typeof data !== 'object') return null;
  const header = (data as { header_image?: unknown }).header_image;
  return isSteamAssetUrl(header) ? header : null;
}

/** Colours for a game's art tile: a two-stop gradient. */
export interface TilePalette {
  from: string;
  to: string;
}

/**
 * Tiles for games with no artwork we may show (not on Steam, no self-hosted logo).
 * Colours only — no logos or key art — picked to feel like each game.
 */
const TILE_PALETTES: Record<string, TilePalette> = {
  valorant: { from: '#FF4655', to: '#4A0F19' },
  bgmi: { from: '#E9A23B', to: '#4A2A05' },
  codm: { from: '#5E6B4E', to: '#141812' },
  clash_of_clans: { from: '#E8B53A', to: '#7A2A1A' },
  fortnite: { from: '#8E4DFF', to: '#1B3FA8' },
  free_fire_max: { from: '#FF7A1A', to: '#5A1400' },
  genshin_impact: { from: '#79A3D9', to: '#262F5C' },
  league_of_legends: { from: '#C89B3C', to: '#0A1428' },
  minecraft: { from: '#5E9E36', to: '#4A2F17' },
  other: { from: '#5A6472', to: '#20252C' },
};

const TILE_LABELS: Record<string, string> = {
  valorant: 'VALORANT',
  bgmi: 'BGMI',
  codm: 'CODM',
  clash_of_clans: 'CLASH',
  fortnite: 'FORTNITE',
  free_fire_max: 'FREE FIRE',
  genshin_impact: 'GENSHIN',
  league_of_legends: 'LEAGUE',
  minecraft: 'MINECRAFT',
  other: 'GAME',
};

function hslHex(h: number, sPct: number, lPct: number): string {
  const s = sPct / 100;
  const l = lPct / 100;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => {
    const k = (n + h / 30) % 12;
    const c = l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return Math.round(c * 255).toString(16).padStart(2, '0');
  };
  return `#${f(0)}${f(8)}${f(4)}`;
}

function hash(value: string): number {
  let h = 0;
  for (let i = 0; i < value.length; i += 1) h = (h * 31 + value.charCodeAt(i)) | 0;
  return Math.abs(h);
}

/** A game's tile colours: its own, else a steady pick from its id or name. */
export function tilePalette(key: string | undefined): TilePalette {
  const k = key ?? '';
  const own = TILE_PALETTES[k];
  if (own) return own;
  const hue = hash(k) % 360;
  return { from: hslHex(hue, 58, 46), to: hslHex((hue + 28) % 360, 52, 14) };
}

const SMALL_WORDS = new Set(['of', 'the', 'and', 'a', 'an', 'to', 'in', 'on']);

/** Short wordmark for a tile: a known label, a short name, else initials ("Grand Theft Auto V" → "GTAV"). */
export function tileLabel(id: string | undefined, name: string | undefined): string {
  if (id && TILE_LABELS[id]) return TILE_LABELS[id];
  const clean = (name ?? '').replace(/[^\p{L}\p{N}\s'-]/gu, ' ').replace(/\s+/g, ' ').trim();
  if (!clean) return 'GAME';
  if (clean.length <= 10) return clean.toUpperCase();
  const words = clean.split(/[\s-]+/).filter((w) => w && !SMALL_WORDS.has(w.toLowerCase()));
  // Numbers stay whole ("007 First Light" → "007FL", "Black Ops 6" → "BO6").
  const initials = words.map((w) => (/^\p{N}+$/u.test(w) ? w : (Array.from(w)[0] ?? ''))).join('').toUpperCase();
  return initials.length >= 2 ? Array.from(initials).slice(0, 5).join('') : Array.from(clean).slice(0, 10).join('').toUpperCase();
}

/** Best artwork for a game: self-hosted logo, then Steam header, else null (use the emoji). */
export function gameArtUrl(game: Pick<Game, 'logo_url' | 'steam_appid'> | undefined): string | null {
  if (!game) return null;
  if (game.logo_url) return game.logo_url;
  return game.steam_appid ? steamHeaderUrl(game.steam_appid) : null;
}

export const CATEGORY_ORDER: readonly GameCategory[] = ['competitive', 'casual', 'story'];

/**
 * A game's category, defaulting to 'competitive' when it's missing or unknown
 * (e.g. the app talking to a database that hasn't run the category migration yet).
 */
export function gameCategory(game: { category?: unknown } | null | undefined): GameCategory {
  const c = game?.category;
  return typeof c === 'string' && (CATEGORY_ORDER as readonly string[]).includes(c) ? (c as GameCategory) : 'competitive';
}

/** Whether a game gets LFG / Squad Finder. Missing (older database) counts as yes. */
export function isSquadable(game: { squadable?: unknown } | null | undefined): boolean {
  return game?.squadable !== false;
}

/** Games grouped by category in display order; empty groups are left out. */
export function groupByCategory<T extends { category?: unknown }>(games: readonly T[]): { category: GameCategory; games: T[] }[] {
  return CATEGORY_ORDER.map((category) => ({ category, games: games.filter((g) => gameCategory(g) === category) })).filter(
    (g) => g.games.length > 0,
  );
}
