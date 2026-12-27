// Game Spaces: pure helpers (unit-tested).
import type { Game } from '../../lib/types';

export interface MyGameRow {
  game_id: string;
  play_status?: string | null;
  rank?: string | null;
  created_at?: string | null;
}

/** My games for the rail: the one I'm playing now, then ranked ones, then the rest by when I added them. */
export function orderSpaceGames(rows: readonly MyGameRow[], games: readonly Game[]): Game[] {
  const byId = new Map(games.map((g) => [g.id, g]));
  const score = (r: MyGameRow) => (r.play_status === 'playing' ? 0 : r.rank?.trim() ? 1 : 2);
  const seen = new Set<string>();
  return [...rows]
    .sort((a, b) => score(a) - score(b) || (a.created_at ?? '').localeCompare(b.created_at ?? ''))
    .map((r) => byId.get(r.game_id))
    .filter((g): g is Game => {
      if (!g || g.id === 'other' || seen.has(g.id)) return false;
      seen.add(g.id);
      return true;
    });
}

/** "Tonight" after 5 pm (and until 4 am), else "Today". */
export function spaceMoment(now: Date = new Date()): 'Today' | 'Tonight' {
  const h = now.getHours();
  return h >= 17 || h < 4 ? 'Tonight' : 'Today';
}

export interface Pulse {
  onNow: number | null;
  lobbies: number | null;
  scrims: number | null;
  recruiting: number | null;
}

/** "4 on now · 3 lobbies open · 1 scrim in the next 24h", or a nudge when it's quiet. */
export function pulseLine(p: Pulse): string {
  const parts = [
    p.onNow ? `${p.onNow} on now` : null,
    p.lobbies ? `${p.lobbies} ${p.lobbies === 1 ? 'lobby' : 'lobbies'} open` : null,
    p.scrims ? `${p.scrims} ${p.scrims === 1 ? 'scrim' : 'scrims'} soon` : null,
    p.recruiting ? `${p.recruiting} ${p.recruiting === 1 ? 'team' : 'teams'} recruiting` : null,
  ].filter(Boolean);
  // The two liveliest facts fit on one line beside the theme's scene; the tiles below have every count.
  return parts.length > 0 ? parts.slice(0, 2).join(' · ') : 'Quiet right now. Start something and players will join.';
}

/** Counts in the HUD strip: "—" while loading, "0" stays honest. */
export function countLabel(n: number | null): string {
  return n === null ? '–' : n > 99 ? '99+' : String(n);
}

const SHORT: Readonly<Record<string, string>> = {
  cs2: 'CS2',
  bgmi: 'BGMI',
  codm: 'CODM',
  pubg_pc: 'PUBG',
  free_fire_max: 'Free Fire',
  league_of_legends: 'LoL',
  genshin_impact: 'Genshin',
  apex_legends: 'Apex',
  clash_of_clans: 'Clash',
  gta_v: 'GTA V',
  dota_2: 'Dota 2',
};

/** Short name for the rail: "CS2", "BGMI", "VALORANT", else the name cut at 14 characters. */
export function shortGameName(game: { id: string; name: string }): string {
  const known = SHORT[game.id];
  if (known) return known;
  return game.name.length <= 14 ? game.name : `${game.name.slice(0, 13).trimEnd()}…`;
}
