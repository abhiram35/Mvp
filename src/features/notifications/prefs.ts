// Notification preferences: push master switch, per-type mutes and quiet hours.
// Server side: get_notification_prefs() / set_notification_prefs(...) (migration 0020). The pure
// helpers here (grouping, time maths, optimistic updates) are unit tested.
import { useCallback, useEffect, useRef, useState } from 'react';
import { isMissingFunction } from '../../lib/paging';
import { errorMessage, supabase } from '../../lib/supabase';
import type { NotificationType } from '../../lib/types';

export interface NotificationPrefs {
  /** Notification types the player muted (never contains an always-on type). */
  muted_types: string[];
  /** 'HH:MM' (24h) or null when quiet hours are off. Both are set, or both null. */
  quiet_start: string | null;
  quiet_end: string | null;
  /** IANA zone the quiet hours are evaluated in. */
  timezone: string;
  push_enabled: boolean;
}

export interface PrefGroup {
  key: string;
  title: string;
  hint: string;
  types: { type: NotificationType; label: string }[];
}

/** Moderation notices (warnings, bans, removals) can never be muted. */
export const ALWAYS_ON_TYPES: readonly NotificationType[] = ['moderation'];

export const PREF_GROUPS: readonly PrefGroup[] = [
  {
    key: 'messages',
    title: 'Messages',
    hint: 'Chats and squad groups',
    types: [{ type: 'message', label: 'New messages' }],
  },
  {
    key: 'friends',
    title: 'Friends & followers',
    hint: 'Requests, followers and invites',
    types: [
      { type: 'friend_request', label: 'Friend requests' },
      { type: 'friend_accepted', label: 'Friend request accepted' },
      { type: 'follow', label: 'New followers' },
      { type: 'party_invite', label: 'Party invites' },
    ],
  },
  {
    key: 'lobby',
    title: 'Lobby & LFG',
    hint: 'People who want to play with you',
    types: [
      { type: 'lfg_request', label: 'Requests to join your lobby' },
      { type: 'lfg_accepted', label: 'Your join request was accepted' },
    ],
  },
  {
    key: 'scrims',
    title: 'Scrims & tournaments',
    hint: 'Teams, matches and cups',
    types: [
      { type: 'team_invite', label: 'Team invites and applications' },
      { type: 'scrim_request', label: 'Scrim requests' },
      { type: 'scrim_update', label: 'Scrim updates' },
      { type: 'tournament_update', label: 'Tournament updates' },
    ],
  },
  {
    key: 'community',
    title: 'Community & clips',
    hint: 'Replies, GGs and comments',
    types: [
      { type: 'community_reply', label: 'Replies to your posts' },
      { type: 'community_solution', label: 'Your answer was chosen' },
      { type: 'clip_comment', label: 'Comments on your clips' },
      { type: 'rating_received', label: 'Teammate ratings' },
    ],
  },
];

const KNOWN_TYPES = new Set<string>(PREF_GROUPS.flatMap((g) => g.types.map((t) => t.type)));

export const DEFAULT_QUIET_START = '22:00';
export const DEFAULT_QUIET_END = '08:00';

/** The device's IANA time zone ("Asia/Kolkata"), or 'UTC' when it cannot be read. */
export function deviceTimeZone(): string {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return typeof tz === 'string' && tz.length > 0 ? tz : 'UTC';
  } catch {
    return 'UTC';
  }
}

export function defaultPrefs(timezone: string = deviceTimeZone()): NotificationPrefs {
  return { muted_types: [], quiet_start: null, quiet_end: null, timezone, push_enabled: true };
}

// ── Time helpers ────────────────────────────────────────────────────────────

/** 'HH:MM' or 'HH:MM:SS' → minutes since midnight, or null when invalid. */
export function parseClock(value: unknown): number | null {
  if (typeof value !== 'string') return null;
  const m = /^(\d{1,2}):(\d{2})(?::\d{2}(?:\.\d+)?)?$/.exec(value.trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  return h <= 23 && min <= 59 ? h * 60 + min : null;
}

/** Minutes since midnight (wraps around a day) → 'HH:MM'. */
export function formatClock(minutes: number): string {
  const total = ((Math.round(minutes) % 1440) + 1440) % 1440;
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

/** Moves a 'HH:MM' time by `delta` minutes, wrapping past midnight. */
export function shiftClock(value: string, delta: number): string {
  return formatClock((parseClock(value) ?? 0) + delta);
}

/** 'HH:MM' → the `time` value the RPC takes ('HH:MM:00'); null stays null. */
export function toPgTime(value: string | null): string | null {
  const m = value == null ? null : parseClock(value);
  return m == null ? null : `${formatClock(m)}:00`;
}

/** True when `nowMinutes` falls inside the quiet window (which may wrap past midnight). */
export function isQuietNow(prefs: Pick<NotificationPrefs, 'quiet_start' | 'quiet_end'>, nowMinutes: number): boolean {
  const start = parseClock(prefs.quiet_start);
  const end = parseClock(prefs.quiet_end);
  if (start == null || end == null || start === end) return false;
  return start < end ? nowMinutes >= start && nowMinutes < end : nowMinutes >= start || nowMinutes < end;
}

// ── Normalising / updating ──────────────────────────────────────────────────

/** Reads get_notification_prefs() (jsonb: object, JSON string, or one-element array) with safe defaults. */
export function normalisePrefs(data: unknown, fallbackTimezone: string = deviceTimeZone()): NotificationPrefs {
  let v: unknown = Array.isArray(data) ? data[0] : data;
  if (typeof v === 'string') {
    try {
      v = JSON.parse(v) as unknown;
    } catch {
      v = null;
    }
  }
  const base = defaultPrefs(fallbackTimezone);
  if (!v || typeof v !== 'object' || Array.isArray(v)) return base;
  const r = v as Record<string, unknown>;
  const start = parseClock(r.quiet_start);
  const end = parseClock(r.quiet_end);
  const quiet = start != null && end != null;
  const muted = Array.isArray(r.muted_types) ? r.muted_types.filter((t): t is string => typeof t === 'string' && !ALWAYS_ON_TYPES.includes(t as NotificationType)) : [];
  return {
    muted_types: [...new Set(muted)],
    quiet_start: quiet ? formatClock(start) : null,
    quiet_end: quiet ? formatClock(end) : null,
    timezone: typeof r.timezone === 'string' && r.timezone ? r.timezone : fallbackTimezone,
    push_enabled: r.push_enabled !== false,
  };
}

export function isMuted(prefs: NotificationPrefs, type: string): boolean {
  return prefs.muted_types.includes(type);
}

/** Mutes / unmutes one type. Always-on and unknown types are left alone. */
export function setTypeMuted(prefs: NotificationPrefs, type: string, muted: boolean): NotificationPrefs {
  if (ALWAYS_ON_TYPES.includes(type as NotificationType) || !KNOWN_TYPES.has(type)) return prefs;
  const rest = prefs.muted_types.filter((t) => t !== type);
  return { ...prefs, muted_types: muted ? [...rest, type] : rest };
}

/** Mutes / unmutes every type of a group at once. */
export function setGroupMuted(prefs: NotificationPrefs, group: PrefGroup, muted: boolean): NotificationPrefs {
  const types = new Set<string>(group.types.map((t) => t.type));
  const rest = prefs.muted_types.filter((t) => !types.has(t));
  return { ...prefs, muted_types: muted ? [...rest, ...types] : rest };
}

export function groupMutedCount(prefs: NotificationPrefs, group: PrefGroup): number {
  return group.types.filter((t) => isMuted(prefs, t.type)).length;
}

/** Turns quiet hours on (22:00 – 08:00 unless a window is already stored) or off. */
export function setQuietEnabled(prefs: NotificationPrefs, on: boolean): NotificationPrefs {
  if (!on) return { ...prefs, quiet_start: null, quiet_end: null };
  return { ...prefs, quiet_start: prefs.quiet_start ?? DEFAULT_QUIET_START, quiet_end: prefs.quiet_end ?? DEFAULT_QUIET_END };
}

export function quietSummary(prefs: Pick<NotificationPrefs, 'quiet_start' | 'quiet_end'>): string {
  return prefs.quiet_start && prefs.quiet_end ? `${prefs.quiet_start} – ${prefs.quiet_end}` : 'Off';
}

// ── API ─────────────────────────────────────────────────────────────────────

export async function fetchNotificationPrefs(): Promise<NotificationPrefs> {
  const { data, error } = await supabase.rpc('get_notification_prefs');
  if (error) {
    // Before migration 0020 is deployed there are no stored prefs: show the defaults (saving then reports the problem).
    if (isMissingFunction(error)) return defaultPrefs();
    throw error;
  }
  return normalisePrefs(data);
}

export async function saveNotificationPrefs(p: NotificationPrefs): Promise<void> {
  const { error } = await supabase.rpc('set_notification_prefs', {
    p_muted_types: p.muted_types,
    p_quiet_start: toPgTime(p.quiet_start),
    p_quiet_end: toPgTime(p.quiet_end),
    p_timezone: p.timezone || deviceTimeZone(),
    p_push_enabled: p.push_enabled,
  });
  if (error) throw error;
}

/**
 * Loads the prefs and saves every change optimistically: the UI updates at once, the newest state
 * is sent to the server (changes made while a save is in flight are coalesced into one follow-up
 * save), and on failure the last saved state comes back together with an error message.
 */
export function useNotificationPrefs() {
  const [prefs, setPrefs] = useState<NotificationPrefs | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const saved = useRef<NotificationPrefs | null>(null);
  const latest = useRef<NotificationPrefs | null>(null);
  const saving = useRef(false);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const commit = useCallback((p: NotificationPrefs) => {
    saved.current = p;
    latest.current = p;
    setPrefs(p);
    setLoadError(null);
    setLoading(false);
  }, []);

  /** Retry after a failed load (shows the spinner again). */
  const reload = useCallback(async () => {
    setLoading(true);
    try {
      const p = await fetchNotificationPrefs();
      if (mounted.current) commit(p);
    } catch (e) {
      if (mounted.current) {
        setLoadError(errorMessage(e));
        setLoading(false);
      }
    }
  }, [commit]);

  // First load. State is only set once the request settles.
  useEffect(() => {
    fetchNotificationPrefs().then(
      (p) => {
        if (mounted.current) commit(p);
      },
      (e: unknown) => {
        if (mounted.current) {
          setLoadError(errorMessage(e));
          setLoading(false);
        }
      },
    );
  }, [commit]);

  const flush = useCallback(async () => {
    if (saving.current) return;
    saving.current = true;
    try {
      // Keep saving until the server has the newest state.
      while (latest.current && latest.current !== saved.current) {
        const sending = latest.current;
        try {
          await saveNotificationPrefs(sending);
          saved.current = sending;
          if (mounted.current) setSaveError(null);
        } catch (e) {
          latest.current = saved.current;
          if (mounted.current) {
            setPrefs(saved.current);
            setSaveError(errorMessage(e));
          }
          return;
        }
      }
    } finally {
      saving.current = false;
    }
  }, []);

  /** Applies `change` to the current prefs, shows it at once and saves in the background. */
  const update = useCallback(
    (change: (p: NotificationPrefs) => NotificationPrefs) => {
      const current = latest.current;
      if (!current) return;
      const next = change(current);
      if (next === current) return;
      latest.current = next;
      setPrefs(next);
      setSaveError(null);
      void flush();
    },
    [flush],
  );

  return { prefs, loading, loadError, saveError, update, reload, dismissError: () => setSaveError(null) };
}
