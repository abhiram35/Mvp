// Each game's colour for Game Spaces (the theme's main colour while you're in that game's space).
// Known games use their brand-ish colour; others get the colour of their art tile.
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
