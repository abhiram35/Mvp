import { useCallback, useEffect, useRef, useState } from 'react';
import { isMissingFunction } from '../../lib/paging';
import { errorMessage, supabase } from '../../lib/supabase';
import { parseMyPlayNow, parsePlayNowList, type MyPlayNow, type PlayNowEntry } from './logic';

export async function setPlayNow(gameId: string, minutes: number, note: string | null): Promise<MyPlayNow | null> {
  const { data, error } = await supabase.rpc('set_play_now', { p_game_id: gameId, p_minutes: minutes, p_note: note });
  if (error) throw error;
  return parseMyPlayNow(data);
}

export async function clearPlayNow(): Promise<void> {
  const { error } = await supabase.rpc('clear_play_now');
  if (error) throw error;
}

/**
 * My live status and who else is on now, for the Play tab. `available` is false when the server
 * doesn't have Play now yet (migration 0029), so the section can stay hidden.
 */
export function usePlayNow(enabled: boolean) {
  const [mine, setMine] = useState<MyPlayNow | null>(null);
  const [others, setOthers] = useState<PlayNowEntry[]>([]);
  const [available, setAvailable] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const req = useRef(0);

  const reload = useCallback((): Promise<void> => {
    if (!enabled) return Promise.resolve();
    const id = ++req.current;
    return Promise.all([supabase.rpc('get_my_play_now'), supabase.rpc('list_play_now', { p_limit: 20 })]).then(
      ([me, list]) => {
        if (id !== req.current) return;
        const err = me.error ?? list.error;
        if (err) {
          if (isMissingFunction(err)) setAvailable(false);
          else setError(errorMessage(err));
        } else {
          setMine(parseMyPlayNow(me.data));
          setOthers(parsePlayNowList(list.data));
          setError(null);
          setAvailable(true);
        }
        setLoaded(true);
      },
      (e: unknown) => {
        if (id !== req.current) return;
        setError(errorMessage(e));
        setLoaded(true);
      },
    );
  }, [enabled]);

  useEffect(() => {
    void reload();
  }, [reload]);

  return { mine, others, available, loaded, error, reload, setMine };
}
