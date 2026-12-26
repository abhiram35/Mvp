// "Find players" on the Friends screen: the list_players RPC (migration 0023) and the small pure
// helpers the list uses (unit-tested in __tests__/directory.test.ts).
import { supabase } from '../../lib/supabase';
import type { Friendship, Profile } from '../../lib/types';

/** Players per page of the directory. */
export const PLAYERS_PAGE = 30;

export interface DirectoryPlayer {
  profile: Profile;
  /** A pending request either way when the list was loaded (friends are not listed). */
  friendship: Pick<Friendship, 'id' | 'status' | 'requester_id'> | null;
  /** Up to 3 game ids, the ones I play too first. */
  games: string[];
  /** How many of my games they play. */
  shared_games: number;
}

/** Where I stand with a player: nothing yet, I asked them, they asked me, or friends. */
export type Relation = 'none' | 'sent' | 'incoming' | 'friends';

function asObject(v: unknown): Record<string, unknown> | null {
  if (typeof v === 'string') {
    try {
      return asObject(JSON.parse(v) as unknown);
    } catch {
      return null;
    }
  }
  return typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}

function normaliseOne(raw: unknown): DirectoryPlayer | null {
  let row = asObject(raw);
  // `returns setof jsonb` may arrive wrapped in a single column, e.g. { list_players: {...} }.
  if (row && !('profile' in row)) {
    const values = Object.values(row);
    row = values.length === 1 ? asObject(values[0]) : null;
  }
  if (!row) return null;
  const profile = asObject(row.profile) as Profile | null;
  if (!profile || typeof profile.id !== 'string' || !profile.username) return null;
  const f = asObject(row.friendship);
  const shared = Number(row.shared_games);
  return {
    profile: { ...profile, languages: Array.isArray(profile.languages) ? profile.languages : [] },
    friendship:
      f && typeof f.id === 'string' && typeof f.requester_id === 'string'
        ? { id: f.id, status: f.status === 'accepted' ? 'accepted' : 'pending', requester_id: f.requester_id }
        : null,
    games: Array.isArray(row.games) ? row.games.filter((g): g is string => typeof g === 'string') : [],
    shared_games: Number.isFinite(shared) && shared > 0 ? Math.floor(shared) : 0,
  };
}

/** Normalises the list_players result (array of objects or single-jsonb-column rows). */
export function normalisePlayers(data: unknown): DirectoryPlayer[] {
  const list = Array.isArray(data) ? data : data == null ? [] : [data];
  return list.map(normaliseOne).filter((p): p is DirectoryPlayer => p !== null);
}

/** Appends a page, skipping players already listed (pages can shift when someone joins meanwhile). */
export function mergePlayers(prev: readonly DirectoryPlayer[], next: readonly DirectoryPlayer[]): DirectoryPlayer[] {
  const seen = new Set(prev.map((p) => p.profile.id));
  return [...prev, ...next.filter((p) => !seen.has(p.profile.id))];
}

/** My relation to a player, from a friendship row (or none). */
export function relationOf(
  friendship: Pick<Friendship, 'status' | 'requester_id'> | null | undefined,
  myId: string | null,
): Relation {
  if (!friendship) return 'none';
  if (friendship.status === 'accepted') return 'friends';
  return friendship.requester_id === myId ? 'sent' : 'incoming';
}

/** "2 games in common: VALORANT, Counter-Strike 2" / "Plays BGMI" / "" (unknown games are skipped). */
export function gamesLine(player: Pick<DirectoryPlayer, 'games' | 'shared_games'>, nameOf: (id: string) => string | undefined): string {
  const names = player.games.map(nameOf).filter((n): n is string => !!n);
  if (player.shared_games > 0) {
    const common = names.slice(0, player.shared_games);
    const label = player.shared_games === 1 ? '1 game in common' : `${player.shared_games} games in common`;
    return common.length > 0 ? `${label}: ${common.join(', ')}` : label;
  }
  return names.length > 0 ? `Plays ${names.join(', ')}` : '';
}

export async function listPlayers(query: string, offset = 0, limit = PLAYERS_PAGE): Promise<DirectoryPlayer[]> {
  const q = query.trim();
  const { data, error } = await supabase.rpc('list_players', { p_query: q || null, p_limit: limit, p_offset: offset });
  if (error) throw error;
  return normalisePlayers(data);
}
