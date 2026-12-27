import { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '../../lib/supabase';
import type { Game } from '../../lib/types';

// Games rarely change, so cache them for the whole app session.
let cache: Game[] | null = null;
let inflight: Promise<Game[]> | null = null;

export async function fetchGames(): Promise<Game[]> {
  if (cache) return cache;
  if (!inflight) {
    inflight = (async () => {
      const { data, error } = await supabase.from('games').select('*').order('name');
      if (error) {
        inflight = null;
        throw error;
      }
      cache = (data ?? []) as Game[];
      return cache;
    })();
  }
  return inflight;
}

/**
 * Games that exist for data reasons but are never offered in pickers or filters:
 * 'other' (0036) is the game of a clip that's untagged or tagged with an unlisted game.
 */
export const HIDDEN_GAME_IDS: readonly string[] = ['other'];
const visible = (list: Game[]) => list.filter((g) => !HIDDEN_GAME_IDS.includes(g.id));

/** All supported games (pickers, filters), plus a lookup by id that also knows hidden ones. */
export function useGames() {
  const [all, setGames] = useState<Game[]>(cache ?? []);
  const [loading, setLoading] = useState(!cache);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetchGames()
      .then((g) => active && setGames(g))
      .catch((e: Error) => active && setError(e.message))
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, []);

  // Stable while the list is unchanged, so it can be a memo / effect dependency.
  const games = useMemo(() => visible(all), [all]);
  const byId = useCallback((id: string | null | undefined) => all.find((g) => g.id === id), [all]);
  return { games, byId, loading, error };
}
