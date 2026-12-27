import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { errorMessage, supabase } from '../../lib/supabase';
import type { Friendship } from '../../lib/types';
import { useUserId } from '../../providers/AuthProvider';
import { fetchProfiles, unknownProfile, type MemberProfile } from '../chat/useConversation';
import { fetchMyFriendships, onFriendshipsChanged } from './api';

export type FriendProfile = MemberProfile;

/** A friendship row plus the *other* person's profile. */
export interface FriendshipWithProfile {
  friendship: Friendship;
  profile: FriendProfile;
}

// Several screens (and sheets on them) use this hook at once: one load per key is shared for a
// moment, so mounting five of them makes one request, not five. A change (realtime or a local
// mutation) makes earlier loads stale, so the first hook to react fetches and the rest reuse it.
const SHARE_MS = 3000;
const sharedLoads = new Map<string, { at: number; promise: Promise<FriendshipWithProfile[]> }>();
let changedAt = 0;

/** Exported for tests. */
export function sharedFriendshipLoad(key: string, load: () => Promise<FriendshipWithProfile[]>, now: number = Date.now()): Promise<FriendshipWithProfile[]> {
  const hit = sharedLoads.get(key);
  if (hit && now - hit.at < SHARE_MS && hit.at > changedAt) return hit.promise;
  const promise = load();
  sharedLoads.set(key, { at: now, promise });
  promise.catch(() => sharedLoads.delete(key));
  return promise;
}
/** Exported for tests. */
export function markFriendshipsChanged(now: number = Date.now()): void {
  changedAt = now;
}

/**
 * Base hook: all of my friendship rows with the other person's profile,
 * refreshed on realtime changes to `friendships` and after local mutations.
 */
export function useFriendships(options: { withProfiles?: boolean; enabled?: boolean } = {}) {
  const withProfiles = options.withProfiles ?? true;
  // enabled: false = load nothing and subscribe to nothing (as if signed out).
  const signedIn = useUserId();
  const myId = options.enabled === false ? null : signedIn;
  const [items, setItems] = useState<FriendshipWithProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const fetchAll = useCallback(async (): Promise<FriendshipWithProfile[]> => {
    if (!myId) return [];
    return sharedFriendshipLoad(`${myId}|${withProfiles}`, async () => {
      const rows = await fetchMyFriendships(myId);
      const otherIds = rows.map((f) => (f.requester_id === myId ? f.addressee_id : f.requester_id));
      const profiles = withProfiles ? await fetchProfiles(otherIds) : [];
      const byId = new Map(profiles.map((p) => [p.id, p]));
      return rows.map((f, i) => {
        const otherId = otherIds[i] ?? '';
        return { friendship: f, profile: byId.get(otherId) ?? unknownProfile(otherId) };
      });
    });
  }, [myId, withProfiles]);

  const commit = useCallback((next: FriendshipWithProfile[]) => {
    if (!mounted.current) return;
    setItems(next);
    setError(null);
    setLoading(false);
  }, []);

  const fail = useCallback((err: unknown) => {
    if (!mounted.current) return;
    setError(errorMessage(err));
    setLoading(false);
  }, []);

  /** Quiet reload (realtime, after mutations): the list stays on screen while it refreshes. */
  const load = useCallback(async () => {
    if (!myId) return;
    try {
      commit(await fetchAll());
    } catch (err) {
      fail(err);
    }
  }, [myId, fetchAll, commit, fail]);

  useEffect(() => {
    if (!myId) return;
    fetchAll().then(commit, fail);
  }, [myId, fetchAll, commit, fail]);

  useEffect(
    () =>
      onFriendshipsChanged(() => {
        markFriendshipsChanged();
        void load();
      }),
    [load],
  );

  useEffect(() => {
    if (!myId) return;
    const channel = supabase
      .channel(`friendships:${myId}:${Math.random().toString(36).slice(2)}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'friendships' }, () => {
        markFriendshipsChanged();
        void load();
      })
      .subscribe();
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [myId, load]);

  // Signed out: nothing to load, so never show a spinner.
  return { myId, items, loading: loading && !!myId, error, reload: load };
}

/** Accepted friends with profiles, sorted by display name. */
export function useFriends() {
  const { items, loading, error, reload } = useFriendships();
  const friends = useMemo(
    () =>
      items
        .filter((i) => i.friendship.status === 'accepted')
        .sort((a, b) => a.profile.display_name.localeCompare(b.profile.display_name)),
    [items],
  );
  return { friends, loading, error, reload };
}

/** Pending requests: `incoming` (sent to me) and `outgoing` (sent by me), newest first. */
export function useFriendRequests() {
  const { myId, items, loading, error, reload } = useFriendships();
  const { incoming, outgoing } = useMemo(() => {
    const pending = items.filter((i) => i.friendship.status === 'pending');
    return {
      incoming: pending.filter((i) => i.friendship.addressee_id === myId),
      outgoing: pending.filter((i) => i.friendship.requester_id === myId),
    };
  }, [items, myId]);
  return { incoming, outgoing, loading, error, reload };
}

/** Number of incoming pending friend requests (for badges). */
export function useIncomingRequestCount(): { count: number; reload: () => Promise<void> } {
  const { myId, items, reload } = useFriendships({ withProfiles: false });
  const count = useMemo(
    () => items.filter((i) => i.friendship.status === 'pending' && i.friendship.addressee_id === myId).length,
    [items, myId],
  );
  return { count, reload };
}
