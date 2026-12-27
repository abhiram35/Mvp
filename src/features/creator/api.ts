// Creator v1 calls (migration 0040): follows, clip views, creator stats.
import { useCallback, useEffect, useRef, useState } from 'react';
import { errorMessage, supabase } from '../../lib/supabase';
import { useUserId } from '../../providers/AuthProvider';
import {
  parseCreatorStats,
  parseFollowRows,
  parseFollowSummary,
  VIEW_AFTER_MS,
  type CreatorStats,
  type FollowRow,
  type FollowSummary,
  type StatPeriod,
} from './logic';

// ── Follows ─────────────────────────────────────────────────────────────────

const followListeners = new Set<(profileId: string) => void>();
/** Tells open profiles / lists that a follow changed (so counts agree everywhere). */
export function onFollowChanged(listener: (profileId: string) => void): () => void {
  followListeners.add(listener);
  return () => {
    followListeners.delete(listener);
  };
}

export async function fetchFollowSummary(profileId: string): Promise<FollowSummary | null> {
  const { data, error } = await supabase.rpc('get_follow_summary', { p_profile_id: profileId });
  if (error) throw error;
  return parseFollowSummary(data);
}

export async function setFollowing(profileId: string, follow: boolean): Promise<FollowSummary | null> {
  const { data, error } = await supabase.rpc(follow ? 'follow_profile' : 'unfollow_profile', { p_profile_id: profileId });
  if (error) throw error;
  followListeners.forEach((l) => l(profileId));
  return parseFollowSummary(data);
}

export async function removeFollower(profileId: string): Promise<void> {
  const { error } = await supabase.rpc('remove_follower', { p_profile_id: profileId });
  if (error) throw error;
  followListeners.forEach((l) => l(profileId));
}

export async function listFollows(kind: 'followers' | 'following', before?: string): Promise<FollowRow[]> {
  const { data, error } = await supabase.rpc('list_follows', { p_kind: kind, p_limit: 50, p_before: before ?? null });
  if (error) throw error;
  return parseFollowRows(data);
}

export async function setHideFollowerCount(hide: boolean): Promise<void> {
  const { error } = await supabase.rpc('set_hide_follower_count', { p_hide: hide });
  if (error) throw error;
}

/**
 * Follow numbers for a profile. `summary` is null until loaded, and stays null when the
 * server doesn't have follows yet (older database): the UI then shows nothing.
 */
export function useFollowSummary(profileId: string | undefined) {
  const [state, setState] = useState<{ id: string | undefined; summary: FollowSummary | null }>({ id: profileId, summary: null });
  const req = useRef(0);

  const load = useCallback(() => {
    if (!profileId) return;
    const rid = ++req.current;
    fetchFollowSummary(profileId).then(
      (summary) => {
        if (rid === req.current) setState({ id: profileId, summary });
      },
      () => {
        if (rid === req.current) setState({ id: profileId, summary: null });
      },
    );
  }, [profileId]);

  useEffect(() => {
    load();
    return onFollowChanged((id) => {
      if (id === profileId) load();
    });
  }, [load, profileId]);

  const summary = state.id === profileId ? state.summary : null;
  const set = useCallback((next: FollowSummary | null) => setState({ id: profileId, summary: next }), [profileId]);
  return { summary, reload: load, set };
}

// ── Clip views ──────────────────────────────────────────────────────────────

const counted = new Set<string>();

/** Records a view (once per clip per app session; the server keeps one per day). Never throws. */
export async function recordClipView(clipId: string): Promise<void> {
  if (counted.has(clipId)) return;
  counted.add(clipId);
  const { error } = await supabase.rpc('record_clip_view', { p_clip_id: clipId });
  if (error) counted.delete(clipId);
}

/** Counts a view once `clipId` has been on screen (`active`) for VIEW_AFTER_MS. Skips your own clips. */
export function useRecordView(clipId: string | null | undefined, active: boolean, mine: boolean): void {
  useEffect(() => {
    if (!clipId || !active || mine || counted.has(clipId)) return;
    const timer = setTimeout(() => void recordClipView(clipId), VIEW_AFTER_MS);
    return () => clearTimeout(timer);
  }, [clipId, active, mine]);
}

// ── Creator stats ───────────────────────────────────────────────────────────

export async function fetchCreatorStats(days: StatPeriod): Promise<CreatorStats | null> {
  const { data, error } = await supabase.rpc('get_creator_stats', { p_days: days });
  if (error) throw error;
  return parseCreatorStats(data);
}

/** My creator stats for a period, with loading / error state. */
export function useCreatorStats(days: StatPeriod) {
  const myId = useUserId();
  const key = `${myId ?? ''}:${days}`;
  const [res, setRes] = useState<{ key: string; stats: CreatorStats | null; error: string | null } | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const req = useRef(0);

  const load = useCallback(() => {
    if (!myId) return Promise.resolve();
    const rid = ++req.current;
    return fetchCreatorStats(days).then(
      (stats) => {
        if (rid !== req.current) return;
        setRes({ key, stats, error: null });
        setRefreshing(false);
      },
      (e: unknown) => {
        if (rid !== req.current) return;
        setRes({ key, stats: null, error: errorMessage(e) });
        setRefreshing(false);
      },
    );
  }, [myId, days, key]);

  useEffect(() => {
    void load();
  }, [load]);

  const refresh = useCallback(() => {
    setRefreshing(true);
    void load();
  }, [load]);

  // While another period loads, keep showing the last numbers (dimmed by the screen) instead of a spinner.
  const current = res?.key === key ? res : null;
  return {
    stats: current?.stats ?? res?.stats ?? null,
    error: current?.error ?? null,
    loading: !res,
    switching: !!res && !current,
    refreshing,
    refresh,
  };
}
