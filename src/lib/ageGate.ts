// Age and parental-consent state shared by lib/ and features/ (which must not import providers):
// the signed-in player's status, the "a parent needs to approve" sheet, the under-13 flag, and the
// client-side block on social writes. The server (migration 0021) enforces all of it; this only
// avoids dead-end taps and keeps teens out of telemetry. No React Native here, so it is unit-tested.

export type AgeBand = 'adult' | 'teen';
export type ConsentStatus = 'not_required' | 'pending' | 'granted' | 'revoked';

export interface AgeStatus {
  /** null = the player has not done the age step (or we don't know, see `source`). */
  band: AgeBand | null;
  consent: ConsentStatus | null;
  /**
   * server: the database answered. local: age step done, but there is no player card yet so the
   * database hasn't stored it. cache: offline, last known answer. unsupported: the database has
   * no age functions yet. unknown: we could not find out (offline on a fresh install).
   */
  source: 'server' | 'local' | 'cache' | 'unsupported' | 'unknown';
}

export const UNKNOWN_AGE: AgeStatus = { band: null, consent: null, source: 'unknown' };

/** A teen whose parent has not (or no longer) approved: read-only. */
export function isConsentBlocked(age: AgeStatus): boolean {
  return age.band === 'teen' && age.consent !== 'granted';
}

// ── Current player ──────────────────────────────────────────────────────────
let currentUser: string | null = null;
let current: AgeStatus = UNKNOWN_AGE;
const statusListeners = new Set<() => void>();

export function setAgeStatus(userId: string | null, status: AgeStatus): void {
  currentUser = userId;
  current = status;
  if (!isConsentBlocked(status)) closeConsentSheet();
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

/** The "a parent needs to approve" sheet. */
export const consentSheet = flag();
/** The player said they are under 13: the app shows only the goodbye screen. */
export const underAge = flag();

export const openConsentSheet = () => consentSheet.set(true);
export const closeConsentSheet = () => consentSheet.set(false);

/** Call before a social action. False (and the sheet opens) when a parent still needs to approve. */
export function ensureConsent(): boolean {
  if (!isConsentBlocked(current)) return true;
  openConsentSheet();
  return false;
}

// ── Server refusals and client-side block, applied to every request ─────────
/** RPCs that interact with other players. Leaving, declining, blocking and reporting stay allowed. */
const SOCIAL_RPCS = new Set([
  'get_or_create_dm', 'accept_lfg_request', 'toggle_post_gg', 'toggle_reply_gg', 'set_solution', 'toggle_clip_gg',
  'post_clip', 'add_clip_comment', 'invite_to_party', 'set_party_ready', 'set_party_voice_link', 'rate_teammate',
  'create_team', 'invite_to_team', 'post_scrim', 'request_scrim', 'set_scrim_lobby', 'report_scrim_result',
  'check_in_scrim', 'claim_scrim_no_show', 'set_scrim_streaming', 'set_scrim_stream_url', 'apply_to_organise',
  'create_tournament', 'update_tournament_info', 'register_team', 'check_in_team', 'report_match_result',
  'set_match_lobby',
]);
/** RPCs that are social only when accepting. */
const ACCEPT_RPCS = new Set(['respond_party_invite', 'respond_team_invite', 'respond_scrim_request']);
/** Tables where a new row reaches other players. Deleting your own is always fine. */
const SOCIAL_TABLES = new Set([
  'messages', 'friendships', 'lfg_posts', 'lfg_requests', 'community_posts', 'community_replies',
]);
/** Editing these is social too (accepting a request, rewriting a post). Closing / declining is not. */
const SOCIAL_EDITS = new Set(['friendships', 'community_posts', 'community_replies']);

/** True when this Supabase REST request would be a social action. */
export function isSocialWrite(url: string, method: string | undefined, body?: unknown): boolean {
  const verb = (method ?? 'GET').toUpperCase();
  if (verb !== 'POST' && verb !== 'PATCH' && verb !== 'PUT') return false;
  const match = /\/rest\/v1\/(rpc\/)?([a-z0-9_]+)(?:[?/]|$)/i.exec(url);
  if (!match) return false;
  const name = match[2] ?? '';
  if (!match[1]) return (verb === 'POST' ? SOCIAL_TABLES : SOCIAL_EDITS).has(name);
  if (ACCEPT_RPCS.has(name)) return typeof body === 'string' && /"p_accept"\s*:\s*true/.test(body);
  return SOCIAL_RPCS.has(name);
}

let refresh: () => void = () => undefined;
/** AuthProvider registers how to re-read the status when the server disagrees with us. */
export function registerAgeRefresh(fn: () => void): void {
  refresh = fn;
}

function urlOf(input: unknown): string {
  if (typeof input === 'string') return input;
  const url = (input as { url?: unknown } | null)?.url;
  return typeof url === 'string' ? url : String(input);
}

/** The fetch given to supabase-js: one central place for 'consent_required' and 'age_required'. */
export function createAgeAwareFetch(base: typeof fetch): typeof fetch {
  const wrapped = async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
    if (isConsentBlocked(current) && isSocialWrite(urlOf(input), init?.method, init?.body)) {
      openConsentSheet();
      return new Response(JSON.stringify({ code: 'P0001', message: 'consent_required' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    const res = await base(input, init);
    if (!res.ok && res.status >= 400 && res.status < 500) {
      try {
        const text = await res.clone().text();
        if (/\bconsent_required\b/.test(text)) {
          openConsentSheet();
          refresh();
        } else if (/\bage_required\b/.test(text)) {
          refresh();
        }
      } catch {
        // reading the copy failed: the caller still gets the original response
      }
    }
    return res;
  };
  // React Native and DOM declare `fetch` with slightly different overloads.
  return wrapped as typeof fetch;
}
