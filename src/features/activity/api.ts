import AsyncStorage from '@react-native-async-storage/async-storage';
import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';
import { useUserId } from '../../providers/AuthProvider';
import { useUnreadNotifications } from '../notifications/unread';
import { activityBadge, type GgGroup, type GgLiker } from './logic';

function asLikers(raw: unknown): GgLiker[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((x): x is Record<string, unknown> => !!x && typeof x === 'object')
    .map((x) => ({
      id: String(x.id ?? ''),
      username: String(x.username ?? ''),
      display_name: String(x.display_name ?? ''),
      avatar_url: typeof x.avatar_url === 'string' ? x.avatar_url : null,
    }));
}

/** GGs on my clips and posts, grouped per item (0037). Empty when the server doesn't have it yet. */
export async function fetchActivityGgs(days = 30): Promise<GgGroup[]> {
  const { data, error } = await supabase.rpc('get_activity_ggs', { p_days: days, p_limit: 40 });
  if (error) return [];
  return ((data ?? []) as Record<string, unknown>[]).map((r) => ({
    kind: r.kind === 'post' ? 'post' : 'clip',
    item_id: String(r.item_id),
    title: typeof r.title === 'string' ? r.title : null,
    platform: typeof r.platform === 'string' ? r.platform : null,
    video_id: typeof r.video_id === 'string' ? r.video_id : null,
    thumb: typeof r.thumb === 'string' ? r.thumb : null,
    gg_count: Number(r.gg_count) || 0,
    last_at: String(r.last_at),
    likers: asLikers(r.likers),
  }));
}

// ── "Seen" time for GGs (device-local; notifications have their own read state) ──
const seenKey = (uid: string) => `gg.activitySeen.v1.${uid}`;
const seenCache = new Map<string, number>();
const listeners = new Set<() => void>();

export async function readGgSeenAt(uid: string): Promise<number> {
  const hit = seenCache.get(uid);
  if (hit !== undefined) return hit;
  const raw = await AsyncStorage.getItem(seenKey(uid)).catch(() => null);
  const v = raw ? Number(raw) || 0 : 0;
  if (!seenCache.has(uid)) seenCache.set(uid, v);
  return seenCache.get(uid) ?? v;
}

export async function markGgsSeen(uid: string, at: number = Date.now()): Promise<void> {
  seenCache.set(uid, at);
  listeners.forEach((l) => l());
  await AsyncStorage.setItem(seenKey(uid), String(at)).catch(() => undefined);
}

/** Header badge: unread notifications + GG groups since the last Activity visit. */
export function useActivityBadge(): { count: number; refresh: () => Promise<void> } {
  const uid = useUserId();
  const { count: unread, refresh: refreshUnread } = useUnreadNotifications();
  const [ggNew, setGgNew] = useState(0);

  const refresh = useCallback(async () => {
    void refreshUnread();
    if (!uid) return;
    const [ggs, seen] = await Promise.all([fetchActivityGgs(), readGgSeenAt(uid)]);
    setGgNew(activityBadge(0, ggs, seen));
  }, [uid, refreshUnread]);

  useEffect(() => {
    // Initial load and whenever Activity marks GGs seen (promise callbacks only, no sync setState).
    let active = true;
    const run = () => {
      if (!uid) return;
      void Promise.all([fetchActivityGgs(), readGgSeenAt(uid)]).then(([ggs, seen]) => {
        if (active) setGgNew(activityBadge(0, ggs, seen));
      });
    };
    run();
    listeners.add(run);
    return () => {
      active = false;
      listeners.delete(run);
    };
  }, [uid]);

  return { count: unread + ggNew, refresh };
}
