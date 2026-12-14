// Community replies (read + realtime).
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLatestRef, useOnReconnect } from '../../lib/hooks';
import { supabase } from '../../lib/supabase';
import type { CommunityReply, CommunityReplyItem, UUID } from '../../lib/types';
import { useBlockedIds } from '../safety/blocks';
import { clearSettledGg } from './gg';
import { channelName, communityErrorMessage, isNotFoundError, normaliseReplyItems } from './shared';

const REPLIES_PAGE_SIZE = 50;

// ── Replies ─────────────────────────────────────────────────────────────────

export async function fetchCommunityReplies(postId: UUID, offset = 0, limit = REPLIES_PAGE_SIZE): Promise<CommunityReplyItem[]> {
  const { data, error } = await supabase.rpc('list_community_replies', { p_post_id: postId, p_limit: limit, p_offset: offset });
  if (error) throw error;
  const rows = normaliseReplyItems(data);
  clearSettledGg(
    'reply',
    rows.map((r) => r.reply.id),
  );
  return rows;
}

/** Solution first, then oldest first (the server already orders like this; keep it stable client-side). */
function orderReplies(list: CommunityReplyItem[]): CommunityReplyItem[] {
  const seen = new Set<string>();
  const unique = list.filter((r) => (seen.has(r.reply.id) ? false : (seen.add(r.reply.id), true)));
  const solution = unique.filter((r) => r.is_solution);
  const rest = unique.filter((r) => !r.is_solution);
  return [...solution, ...rest];
}

/**
 * Replies for a post, live: new / deleted replies (from anyone) trigger a re-fetch.
 * `onChange` runs after each realtime-driven re-fetch (e.g. to refresh the post's counts).
 */
export function useCommunityReplies(postId: UUID | undefined, onChange?: () => void) {
  const { blockedIds } = useBlockedIds();
  const [items, setItems] = useState<CommunityReplyItem[]>([]);
  const [loading, setLoading] = useState(!!postId);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const generation = useRef(0);
  const loadedCount = useRef(0);
  const itemsRef = useLatestRef(items);
  const onChangeRef = useLatestRef(onChange);

  // A different post: forget the old replies right away (state adjusted during render).
  const [shownPostId, setShownPostId] = useState(postId);
  if (shownPostId !== postId) {
    setShownPostId(postId);
    setItems([]);
    setError(null);
    setHasMore(false);
    setLoading(!!postId);
  }

  const commit = useCallback((gen: number, rows: CommunityReplyItem[], limit: number) => {
    if (gen !== generation.current) return;
    loadedCount.current = rows.length;
    setHasMore(rows.length >= limit);
    setItems(orderReplies(rows));
    setError(null);
    setLoading(false);
  }, []);

  const fail = useCallback((gen: number, silent: boolean, e: unknown) => {
    if (gen !== generation.current) return;
    if (isNotFoundError(e)) {
      setItems([]);
      setError(null);
    } else if (!silent) setError(communityErrorMessage(e));
    setLoading(false);
  }, []);

  /** (Re)loads everything shown so far, in one request. */
  const reload = useCallback(
    async (silent = false) => {
      const gen = ++generation.current;
      if (!postId) {
        setItems([]);
        setLoading(false);
        return;
      }
      if (!silent) setLoading(true);
      const limit = Math.max(REPLIES_PAGE_SIZE, loadedCount.current + 5);
      try {
        commit(gen, await fetchCommunityReplies(postId, 0, limit), limit);
      } catch (e) {
        fail(gen, silent, e);
      }
    },
    [postId, commit, fail],
  );

  useEffect(() => {
    const gen = ++generation.current;
    loadedCount.current = 0;
    if (!postId) return;
    fetchCommunityReplies(postId, 0, REPLIES_PAGE_SIZE).then(
      (rows) => commit(gen, rows, REPLIES_PAGE_SIZE),
      (e: unknown) => fail(gen, false, e),
    );
  }, [postId, commit, fail]);

  const loadMore = useCallback(async () => {
    if (!postId || loadingMore || !hasMore || loading) return;
    const gen = generation.current;
    setLoadingMore(true);
    try {
      const rows = await fetchCommunityReplies(postId, loadedCount.current, REPLIES_PAGE_SIZE);
      if (gen !== generation.current) return;
      loadedCount.current += rows.length;
      setHasMore(rows.length >= REPLIES_PAGE_SIZE);
      setItems((prev) => orderReplies([...prev, ...rows]));
    } catch {
      // Leave hasMore as is; the next scroll retries.
    } finally {
      if (gen === generation.current) setLoadingMore(false);
    }
  }, [postId, loadingMore, hasMore, loading]);

  // Realtime: INSERT is filtered by post_id. DELETE payloads usually only carry the
  // primary key, so DELETE is unfiltered and matched against the replies we show.
  useEffect(() => {
    if (!postId) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const schedule = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        void reload(true).then(() => onChangeRef.current?.());
      }, 250);
    };
    const channel = supabase
      .channel(channelName(`community-replies-${postId}`))
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'community_replies', filter: `post_id=eq.${postId}` },
        schedule,
      )
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'community_replies' }, (payload) => {
        const old = payload.old as Partial<CommunityReply> | undefined;
        if (old?.post_id === postId || (old?.id && itemsRef.current.some((r) => r.reply.id === old.id))) schedule();
      })
      .subscribe();
    return () => {
      if (timer) clearTimeout(timer);
      void supabase.removeChannel(channel);
    };
  }, [postId, reload, itemsRef, onChangeRef]);

  const replies = useMemo(() => items.filter((r) => !blockedIds.has(r.reply.author_id)), [items, blockedIds]);

  useOnReconnect(() => {
    if (error) void reload();
  });

  return { replies, loading, loadingMore, error, hasMore, reload, loadMore };
}

