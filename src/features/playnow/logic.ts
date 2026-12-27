// Pure helpers for "Play now" (migration 0029): parsing the RPC rows and the time left.
import type { Profile } from '../../lib/types';

export interface MyPlayNow {
  game_id: string;
  until: string;
  note: string | null;
}

export interface PlayNowEntry extends MyPlayNow {
  profile: Profile;
  is_friend: boolean;
  plays_my_game: boolean;
}

/** Durations offered when going live, in minutes. */
export const PLAY_NOW_DURATIONS = [
  { value: 30, label: '30 min' },
  { value: 60, label: '1 hour' },
  { value: 120, label: '2 hours' },
] as const;

export const PLAY_NOW_NOTE_MAX = 80;

function asObject(v: unknown): Record<string, unknown> | null {
  if (typeof v === 'string') {
    try {
      return asObject(JSON.parse(v) as unknown);
    } catch {
      return null;
    }
  }
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  // `returns jsonb` / `setof jsonb` can arrive wrapped in one column ({ get_my_play_now: {...} }).
  const keys = Object.keys(o);
  if (keys.length === 1 && !('game_id' in o) && !('profile' in o)) return asObject(o[keys[0]!]);
  return o;
}

export function parseMyPlayNow(data: unknown, now = Date.now()): MyPlayNow | null {
  const o = asObject(Array.isArray(data) ? data[0] : data);
  if (!o || typeof o.game_id !== 'string' || typeof o.until !== 'string') return null;
  if (!(Date.parse(o.until) > now)) return null;
  return { game_id: o.game_id, until: o.until, note: typeof o.note === 'string' && o.note ? o.note : null };
}

export function parsePlayNowList(data: unknown, now = Date.now()): PlayNowEntry[] {
  const list = Array.isArray(data) ? data : data == null ? [] : [data];
  const out: PlayNowEntry[] = [];
  for (const raw of list) {
    const o = asObject(raw);
    const mine = parseMyPlayNow(o, now);
    const profile = asObject(o?.profile) as Profile | null;
    if (!o || !mine || !profile || typeof profile.id !== 'string' || !profile.username) continue;
    out.push({
      ...mine,
      profile: { ...profile, languages: Array.isArray(profile.languages) ? profile.languages : [] },
      is_friend: o.is_friend === true,
      plays_my_game: o.plays_my_game === true,
    });
  }
  return out;
}

/** "42 min left", "1 h 10 min left", "ending now". */
export function timeLeftLabel(until: string, now = Date.now()): string {
  const mins = Math.ceil((Date.parse(until) - now) / 60_000);
  if (!Number.isFinite(mins) || mins <= 1) return 'ending now';
  if (mins < 60) return `${mins} min left`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m ? `${h} h ${m} min left` : `${h} h left`;
}
