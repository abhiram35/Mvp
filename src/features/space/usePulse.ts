// Live counts for a Game Space's HUD strip: open lobbies, scrims in the next 24 hours, teams
// recruiting. Cheap head-only counts, shared for a minute per game, refreshed on pull.
import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';
import type { Pulse } from './logic';

const TTL_MS = 60_000;
const cache = new Map<string, { at: number; pulse: Pulse }>();
const EMPTY: Pulse = { onNow: null, lobbies: null, scrims: null, recruiting: null };

async function count(q: PromiseLike<{ count: number | null; error: unknown }>): Promise<number | null> {
  try {
    const { count: n, error } = await q;
    return error ? null : (n ?? 0);
  } catch {
    return null;
  }
}

export async function fetchPulse(gameId: string | null): Promise<Pulse> {
  const now = new Date();
  const soon = new Date(now.getTime() + 24 * 3600_000);
  let lobbies = supabase.from('lfg_posts').select('id', { count: 'exact', head: true }).eq('status', 'open').gt('expires_at', now.toISOString());
  let scrims = supabase
    .from('scrims')
    .select('id', { count: 'exact', head: true })
    .eq('status', 'open')
    .is('challenged_team_id', null)
    .gt('scheduled_at', now.toISOString())
    .lt('scheduled_at', soon.toISOString());
  let recruiting = supabase
    .from('team_openings')
    .select('id, teams!inner(game_id)', { count: 'exact', head: true })
    .eq('status', 'open')
    .gt('expires_at', now.toISOString());
  if (gameId) {
    lobbies = lobbies.eq('game_id', gameId);
    scrims = scrims.eq('game_id', gameId);
    recruiting = recruiting.eq('teams.game_id', gameId);
  }
  const [l, s, r] = await Promise.all([count(lobbies), count(scrims), count(recruiting)]);
  return { onNow: null, lobbies: l, scrims: s, recruiting: r };
}

export function usePulse(gameId: string | null) {
  const key = gameId ?? 'all';
  const [state, setState] = useState<{ key: string; pulse: Pulse }>(() => ({ key, pulse: cache.get(key)?.pulse ?? EMPTY }));

  const load = useCallback(
    (force: boolean) => {
      const hit = cache.get(key);
      if (!force && hit && Date.now() - hit.at < TTL_MS) {
        setState({ key, pulse: hit.pulse });
        return Promise.resolve();
      }
      return fetchPulse(gameId).then((pulse) => {
        cache.set(key, { at: Date.now(), pulse });
        setState({ key, pulse });
      });
    },
    [key, gameId],
  );

  useEffect(() => {
    const id = setTimeout(() => void load(false), 0);
    return () => clearTimeout(id);
  }, [load]);

  return { pulse: state.key === key ? state.pulse : (cache.get(key)?.pulse ?? EMPTY), refresh: () => load(true) };
}
