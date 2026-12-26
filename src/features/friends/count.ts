import { useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';
import { useFriendships } from './hooks';

/** Another player's friend count (get_friend_count, migration 0024). Null when it can't be read. */
export async function fetchFriendCount(profileId: string): Promise<number | null> {
  const { data, error } = await supabase.rpc('get_friend_count', { p_profile_id: profileId });
  if (error) return null; // e.g. the function isn't deployed yet: the card falls back to Solutions
  const n = Number(data);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : null;
}

/**
 * How many friends a player has, for the stat strip. My own count comes from my friendship rows
 * (live, works without 0024); anyone else's from the server. Null while unknown.
 */
export function useFriendCount(profileId: string | null | undefined, own: boolean): number | null {
  const mine = useFriendships({ withProfiles: false, enabled: own });
  const [remote, setRemote] = useState<{ id: string; n: number | null } | null>(null);

  useEffect(() => {
    if (own || !profileId) return;
    let live = true;
    fetchFriendCount(profileId).then((n) => {
      if (live) setRemote({ id: profileId, n });
    });
    return () => {
      live = false;
    };
  }, [profileId, own]);

  if (own) return mine.loading || mine.error ? null : mine.items.filter((i) => i.friendship.status === 'accepted').length;
  return remote && remote.id === profileId ? remote.n : null;
}
