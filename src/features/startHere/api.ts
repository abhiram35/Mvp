// Start-here signals from existing tables (head-only counts; a failed count reads as 0, so the
// card errs on the side of showing).
import { supabase } from '../../lib/supabase';
import { fetchMyParty } from '../party/api';
import { fetchMyGameIds } from '../squad/api';
import type { StartHereLocal, StartHereSignals } from './logic';
import { readLocal } from './progress';

async function count(q: PromiseLike<{ count: number | null; error: unknown }>): Promise<number> {
  try {
    const { count: n, error } = await q;
    return error ? 0 : (n ?? 0);
  } catch {
    return 0;
  }
}

export interface StartHereData {
  signals: StartHereSignals;
  local: StartHereLocal;
  gameIds: string[];
}

export async function fetchStartHere(myId: string): Promise<StartHereData> {
  const head = { count: 'exact', head: true } as const;
  const [friendsA, friendsB, clips, requests, posts, party, gameIds, local] = await Promise.all([
    count(supabase.from('friendships').select('id', head).eq('status', 'accepted').eq('requester_id', myId)),
    count(supabase.from('friendships').select('id', head).eq('status', 'accepted').eq('addressee_id', myId)),
    count(supabase.from('clips').select('id', head).eq('author_id', myId).is('removed_at', null)),
    count(supabase.from('lfg_requests').select('id', head).eq('requester_id', myId)),
    count(supabase.from('lfg_posts').select('id', head).eq('author_id', myId)),
    fetchMyParty().catch(() => null),
    fetchMyGameIds(myId).catch(() => [] as string[]),
    readLocal(myId),
  ]);
  return {
    signals: { friends: friendsA + friendsB, partyMembers: party?.members.length ?? 0, clips, lobbyJoins: requests + posts },
    local,
    gameIds,
  };
}
