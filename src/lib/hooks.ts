import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { errorMessage } from './supabase';
import { getOnline, onReconnect, subscribeOnline } from './network';

/** Current time in ms, re-read every `intervalMs` so "12m ago" style labels stay accurate. */
export function useNow(intervalMs = 60_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}

/**
 * A ref that always holds the latest `value`, for callbacks that must not change identity
 * (focus listeners, timers). Updated after commit; read it only inside callbacks/effects.
 */
export function useLatestRef<T>(value: T) {
  const ref = useRef(value);
  useEffect(() => {
    ref.current = value;
  });
  return ref;
}

/** True while the device has a connection (unknown counts as online). */
export function useIsOnline(): boolean {
  return useSyncExternalStore(
    (notify) => subscribeOnline(() => notify()),
    getOnline,
    () => true,
  );
}

/**
 * Runs `cb` every time the device comes back online. Drop this into any existing loader to get
 * retry-on-reconnect: `useOnReconnect(() => void reload())`.
 */
export function useOnReconnect(cb: () => void): void {
  const ref = useLatestRef(cb);
  useEffect(() => onReconnect(() => ref.current()), [ref]);
}

export interface AsyncData<T> {
  data: T | null;
  /** First load in flight and nothing to show yet. */
  loading: boolean;
  /** A reload is in flight while `data` stays on screen. */
  refreshing: boolean;
  /** Friendly message of the last failure (cleared on the next success). */
  error: string | null;
  /** Re-run the fetch. Wire to `<ErrorState onRetry={retry} />` or pull-to-refresh. */
  retry: () => Promise<void>;
  /** Alias of `retry`. */
  refetch: () => Promise<void>;
}

/**
 * Shared loader: runs `fetcher` on mount and when `deps` change, keeps the last good data while
 * reloading, never sets state after unmount, and automatically refetches when connectivity returns
 * after a failure. `enabled: false` skips fetching (e.g. while signed out).
 */
export function useAsyncData<T>(
  fetcher: () => Promise<T>,
  deps: readonly unknown[],
  options: { enabled?: boolean } = {},
): AsyncData<T> {
  const enabled = options.enabled ?? true;
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fetcherRef = useLatestRef(fetcher);
  const mounted = useRef(true);
  const runId = useRef(0);
  const errorRef = useRef<string | null>(null);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const load = useCallback(async () => {
    const id = ++runId.current;
    try {
      const result = await fetcherRef.current();
      if (!mounted.current || id !== runId.current) return;
      setData(result);
      errorRef.current = null;
      setError(null);
    } catch (err) {
      if (!mounted.current || id !== runId.current) return;
      const msg = errorMessage(err);
      errorRef.current = msg;
      setError(msg);
    } finally {
      if (mounted.current && id === runId.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** User/reconnect-triggered reload: flags `refreshing` so pull-to-refresh and retry buttons can show progress. */
  const run = useCallback(() => {
    setRefreshing(true);
    return load();
  }, [load]);

  useEffect(() => {
    if (enabled) void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, load, ...deps]);

  // Back online after a failed load: try again without the user having to tap anything.
  useOnReconnect(() => {
    if (enabled && errorRef.current) void run();
  });

  return { data, loading: enabled && loading, refreshing, error, retry: run, refetch: run };
}
