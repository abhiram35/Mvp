// Age state shared by lib/ and features/ (which must not import providers): the signed-in player's
// age band and the under-13 flag. Under-18s are never identified in telemetry. The server
// (migration 0021) enforces the age step. No React Native here, so it is unit-tested.

export type AgeBand = 'adult' | 'teen';

export interface AgeStatus {
  /** null = the player has not done the age step (or we don't know, see `source`). */
  band: AgeBand | null;
  /**
   * server: the database answered. local: age step done, but there is no player card yet so the
   * database hasn't stored it. cache: offline, last known answer. unsupported: the database has
   * no age functions yet. unknown: we could not find out (offline on a fresh install).
   */
  source: 'server' | 'local' | 'cache' | 'unsupported' | 'unknown';
}

export const UNKNOWN_AGE: AgeStatus = { band: null, source: 'unknown' };

// ── Current player ──────────────────────────────────────────────────────────
let currentUser: string | null = null;
let current: AgeStatus = UNKNOWN_AGE;
const statusListeners = new Set<() => void>();

export function setAgeStatus(userId: string | null, status: AgeStatus): void {
  currentUser = userId;
  current = status;
  statusListeners.forEach((l) => l());
}

export const getAgeStatus = (): AgeStatus => current;

/** Only adults (or a database without the age feature) may be identified in telemetry. */
export function canIdentifyForTelemetry(userId: string): boolean {
  if (currentUser !== userId) return false;
  return current.source === 'unsupported' || current.band === 'adult';
}

/**
 * Like canIdentifyForTelemetry, but waits for the status to load first (app_open fires before the
 * profile has arrived). Resolves false if it never does: unknown players are treated as teens.
 */
export function telemetryAllowed(userId: string, timeoutMs = 10_000): Promise<boolean> {
  const known = () => currentUser === userId && current.source !== 'unknown';
  if (known()) return Promise.resolve(canIdentifyForTelemetry(userId));
  return new Promise((resolve) => {
    const done = (allowed: boolean) => {
      clearTimeout(timer);
      statusListeners.delete(listener);
      resolve(allowed);
    };
    const listener = () => {
      if (known()) done(canIdentifyForTelemetry(userId));
    };
    const timer = setTimeout(() => done(false), timeoutMs);
    statusListeners.add(listener);
  });
}

// ── Small observable flags (read with useSyncExternalStore) ─────────────────
function flag() {
  let value = false;
  const listeners = new Set<() => void>();
  return {
    get: () => value,
    set(next: boolean) {
      if (value === next) return;
      value = next;
      listeners.forEach((l) => l());
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

/** The player said they are under 13: the app shows only the goodbye screen. */
export const underAge = flag();

let refresh: () => void = () => undefined;
/** AuthProvider registers how to re-read the status when the server disagrees with us. */
export function registerAgeRefresh(fn: () => void): void {
  refresh = fn;
}

/** The fetch given to supabase-js: one central place that notices 'age_required'. */
export function createAgeAwareFetch(base: typeof fetch): typeof fetch {
  const wrapped = async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
    const res = await base(input, init);
    if (!res.ok && res.status >= 400 && res.status < 500) {
      try {
        if (/\bage_required\b/.test(await res.clone().text())) refresh();
      } catch {
        // reading the copy failed: the caller still gets the original response
      }
    }
    return res;
  };
  // React Native and DOM declare `fetch` with slightly different overloads.
  return wrapped as typeof fetch;
}
