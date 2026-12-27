// Each game's colour for Game Spaces (the theme's main colour while you're in that game's space).
// Known games use their brand-ish colour; others get the colour of their art tile.
import { ensureContrast } from '../../theme/design';
import { tilePalette } from '../games/art';

export const GAME_ACCENTS: Readonly<Record<string, string>> = {
  valorant: '#FF4655',
  cs2: '#E8A33D',
  bgmi: '#F5B700',
  pubg_pc: '#F2A900',
  codm: '#9BD13B',
  free_fire_max: '#FF7A1A',
  fortnite: '#9D5CFF',
  apex_legends: '#DA292A',
  genshin_impact: '#6FA8DC',
  league_of_legends: '#C89B3C',
  dota_2: '#C23C2A',
  minecraft: '#6BBE45',
  clash_of_clans: '#F2C14E',
  gta_v: '#57B65F',
};

/** The colour of a game's space, or null for "All games" / hidden games (keep the theme's own). */
export function gameAccent(gameId: string | null | undefined): string | null {
  if (!gameId || gameId === 'other') return null;
  return GAME_ACCENTS[gameId] ?? tilePalette(gameId).from;
}

const inkCache = new WeakMap<object, Map<string, string>>();

/**
 * A game's colour as text on this theme (≥ 4.5:1 on the background and the raised surface), for
 * game names in feeds; falls back to `fallback` for "General" / unknown games. Cached per theme.
 */
export function gameInk(
  theme: { colors: { bg: string; surface: string } },
  gameId: string | null | undefined,
  fallback: string,
): string {
  const accent = gameAccent(gameId);
  if (!accent) return fallback;
  let m = inkCache.get(theme);
  if (!m) inkCache.set(theme, (m = new Map()));
  let ink = m.get(accent);
  if (!ink) m.set(accent, (ink = ensureContrast(accent, [theme.colors.bg, theme.colors.surface], 4.5)));
  return ink;
}
