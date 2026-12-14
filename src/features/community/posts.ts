// Community feed + single post reads.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useOnReconnect } from '../../lib/hooks';
import { supabase } from '../../lib/supabase';
import type { CommunityPostKind, CommunityPostSummary, CommunitySort, UUID } from '../../lib/types';
import { useBlockedIds } from '../safety/blocks';
import { clearSettledGg } from './gg';
import { FEED_PAGE_SIZE, communityErrorMessage, isNotFoundError, messageOf, normalisePostSummaries } from './shared';

// ── Feed ────────────────────────────────────────────────────────────────────

export interface CommunityFeedParams {
  sort: CommunitySort;
  kind: CommunityPostKind | null;
  gameId: string | null;
  /** Free text; blank = no search. */
  search: string | null;
}

export async function fetchCommunityPosts(params: CommunityFeedParams, offset = 0, limit = FEED_PAGE_SIZE): Promise<CommunityPostSummary[]> {
  const search = params.search?.trim() ? params.search.trim() : null;
  const { data, error } = await supabase.rpc('list_community_posts', {
    p_sort: params.sort,
    p_kind: params.kind,
    p_game_id: params.gameId,
    p_search: search,
    p_limit: limit,
    p_offset: offset,
  });
  if (error) throw error;
  const rows = normalisePostSummaries(data);
  clearSettledGg(
    'post',
    rows.map((r) => r.post.id),
  );
  return rows;
}

/** Paged community feed. Hides posts by players I blocked (the server also hides both directions). */
export function useCommunityFeed({ sort, kind, gameId, search }: CommunityFeedParams) {
  const { blockedIds } = useBlockedIds();
  const [items, setItems] = useState<CommunityPostSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loadMoreError, setLoadMoreError] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const generation = useRef(0);
  const offset = useRef(0);
  const loadingMoreRef = useRef(false);
  const searchKey = search?.trim() || null;

  // Filters changed: show the spinner and drop the old rows straight away (adjusting state
  // during render, so the request itself can live in an effect without a synchronous reset).
  const queryKey = [sort, kind ?? '', gameId ?? '', searchKey ?? ''].join('|');
  const [activeKey, setActiveKey] = useState(queryKey);
  if (activeKey !== queryKey) {
    setActiveKey(queryKey);
    setLoading(true);
    setItems([]);
    setError(null);
    setLoadingMore(false);
  }

  const commitFirstPage = useCallback((gen: number, rows: CommunityPostSummary[]) => {
    if (gen !== generation.current) return;
    setItems(rows);
    offset.current = rows.length;
    setHasMore(rows.length >= FEED_PAGE_SIZE);
    setError(null);
    setLoadMoreError(null);
    setLoading(false);
    setRefreshing(false);
  }, []);

  const failFirstPage = useCallback((gen: number, mode: 'initial' | 'refresh' | 'silent', e: unknown) => {
    if (gen !== generation.current) return;
    // Keep stale rows on a failed background refresh.
    if (mode !== 'silent') setError(messageOf(e));
    setLoading(false);
    setRefreshing(false);
  }, []);

  /** Retry (spinner), pull-to-refresh, or a quiet background reload. */
  const load = useCallback(
    async (mode: 'initial' | 'refresh' | 'silent') => {
      const gen = ++generation.current;
      loadingMoreRef.current = false;
      setLoadingMore(false);
      if (mode === 'initial') {
        setLoading(true);
        setItems([]);
        setError(null);
      }
      if (mode === 'refresh') setRefreshing(true);
      try {
        commitFirstPage(gen, await fetchCommunityPosts({ sort, kind, gameId, search: searchKey }, 0));
      } catch (e) {
        failFirstPage(gen, mode, e);
      }
    },
    [sort, kind, gameId, searchKey, commitFirstPage, failFirstPage],
  );

  // First page for the current filters. State is only set once the request settles.
  useEffect(() => {
    const gen = ++generation.current;
    loadingMoreRef.current = false;
    fetchCommunityPosts({ sort, kind, gameId, search: searchKey }, 0).then(
      (rows) => commitFirstPage(gen, rows),
      (e: unknown) => failFirstPage(gen, 'initial', e),
    );
  }, [sort, kind, gameId, searchKey, commitFirstPage, failFirstPage]);

  const loadMore = useCallback(async () => {
    if (loadingMoreRef.current || !hasMore || loading || refreshing) return;
    const gen = generation.current;
    loadingMoreRef.current = true;
    setLoadingMore(true);
    try {
      const rows = await fetchCommunityPosts({ sort, kind, gameId, search: searchKey }, offset.current);
      if (gen !== generation.current) return;
      offset.current += rows.length;
      setHasMore(rows.length >= FEED_PAGE_SIZE);
      setLoadMoreError(null);
      // Hot ordering can shift between pages: skip anything already shown.
      setItems((prev) => {
        const seen = new Set(prev.map((p) => p.post.id));
        return [...prev, ...rows.filter((r) => !seen.has(r.post.id))];
      });
    } catch (e) {
      if (gen === generation.current) setLoadMoreError(messageOf(e));
    } finally {
      if (gen === generation.current) {
        loadingMoreRef.current = false;
        setLoadingMore(false);
      }
    }
  }, [hasMore, loading, refreshing, sort, kind, gameId, searchKey]);

  const posts = useMemo(() => items.filter((p) => !blockedIds.has(p.post.author_id)), [items, blockedIds]);

  // Back online after a failed load: try again without a tap.
  useOnReconnect(() => {
    if (error && items.length === 0) void load('initial');
  });

  return {
    posts,
    loading,
    refreshing,
    loadingMore,
    error,
    loadMoreError,
    hasMore,
    empty: !loading && !error && posts.length === 0,
    refresh: () => load('refresh'),
    reloadSilently: () => load('silent'),
    retry: () => load('initial'),
    loadMore,
  };
}

// ── Single post ─────────────────────────────────────────────────────────────

export async function fetchCommunityPost(id: UUID): Promise<CommunityPostSummary | null> {
  const { data, error } = await supabase.rpc('get_community_post', { p_post_id: id });
  if (error) throw error;
  const row = normalisePostSummaries(data)[0] ?? null;
  if (row) clearSettledGg('post', [row.post.id]);
  return row;
}

/** One post, or null when it's missing / hidden / by a player I blocked. */
export function useCommunityPost(id: UUID | undefined) {
  const { blockedIds } = useBlockedIds();
  const [summary, setSummary] = useState<CommunityPostSummary | null>(null);
  const [loading, setLoading] = useState(!!id);
  const [error, setError] = useState<string | null>(null);
  const requestId = useRef(0);

  // A different post: forget the old one right away (state adjusted during render).
  const [shownId, setShownId] = useState(id);
  if (shownId !== id) {
    setShownId(id);
    setSummary(null);
    setError(null);
    setLoading(!!id);
  }

  const commit = useCallback((reqId: number, row: CommunityPostSummary | null) => {
    if (reqId !== requestId.current) return;
    setSummary(row);
    setError(null);
    setLoading(false);
  }, []);

  const fail = useCallback((reqId: number, silent: boolean, e: unknown) => {
    if (reqId !== requestId.current) return;
    if (isNotFoundError(e)) {
      // Deleted / hidden: show the not-found state rather than an error.
      setSummary(null);
      setError(null);
    } else if (!silent) setError(communityErrorMessage(e));
    setLoading(false);
  }, []);

  const reload = useCallback(
    async (silent = false) => {
      const reqId = ++requestId.current;
      if (!id) {
        setSummary(null);
        setLoading(false);
        return;
      }
      if (!silent) setLoading(true);
      try {
        commit(reqId, await fetchCommunityPost(id));
      } catch (e) {
        fail(reqId, silent, e);
      }
    },
    [id, commit, fail],
  );

  useEffect(() => {
    const reqId = ++requestId.current;
    if (!id) return;
    fetchCommunityPost(id).then(
      (row) => commit(reqId, row),
      (e: unknown) => fail(reqId, false, e),
    );
  }, [id, commit, fail]);

  const visible = summary && !blockedIds.has(summary.post.author_id) ? summary : null;
  useOnReconnect(() => {
    if (error) void reload();
  });

  return { summary: visible, loading, error, reload };
}

