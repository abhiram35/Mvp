import type { Cs2Stats } from '../../lib/types';

export interface Cs2StatTile {
  value: string;
  label: string;
}

function count(n: number): string {
  return Math.round(n).toLocaleString('en-IN');
}

function percent(part: number, whole: number): string {
  return `${Math.round((part / whole) * 100)}%`;
}

/** Whether there is enough to show (a few kills or deaths; brand-new accounts stay hidden). */
export function hasCs2Stats(stats: Cs2Stats | null | undefined): stats is Cs2Stats {
  return !!stats && typeof stats.kills === 'number' && typeof stats.deaths === 'number' && stats.kills + stats.deaths > 0;
}

/**
 * The four tiles on the Steam card: K/D, headshot share of kills, match win rate (or round wins when
 * Steam has no match totals) and MVPs. Never divides by zero.
 */
export function cs2Tiles(stats: Cs2Stats): Cs2StatTile[] {
  const kd = stats.deaths > 0 ? stats.kills / stats.deaths : stats.kills;
  const tiles: Cs2StatTile[] = [
    { value: kd.toFixed(2), label: 'K/D' },
    { value: stats.kills > 0 ? percent(stats.headshots, stats.kills) : '0%', label: 'Headshots' },
  ];
  if (stats.matches_played > 0) tiles.push({ value: percent(stats.matches_won, stats.matches_played), label: 'Match wins' });
  else if (stats.rounds > 0) tiles.push({ value: percent(stats.rounds_won, stats.rounds), label: 'Round wins' });
  else tiles.push({ value: count(stats.kills), label: 'Kills' });
  tiles.push({ value: count(stats.mvps), label: 'MVPs' });
  return tiles;
}
