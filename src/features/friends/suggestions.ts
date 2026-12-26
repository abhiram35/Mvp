// "Suggested for you" on the Friends screen: the suggest_friends RPC (migration 0027), the reason
// line under each card, and the suggestions a player dismissed (kept on this device only).
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useCallback, useEffect, useRef, useState } from 'react';
import { errorMessage, supabase } from '../../lib/supabase';
import type { Profile, Region } from '../../lib/types';
import { regionLabel } from '../lfg/format';

export interface FriendSuggestion {
  profile: Profile;
  /** Up to 3 game ids, the ones I play too first. */
  games: string[];
  mutual_friends: number;
  shared_games: number;
  teammate: boolean;
  chatted: boolean;
  same_region: boolean;
  same_language: boolean;
}

function asObject(v: unknown): Record<string, unknown> | null {
  if (typeof v === 'string') {
    try {
      return asObject(JSON.parse(v) as unknown);
    } catch {
      return null;
    }
  }
  return typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}

function count(v: unknown): number {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

function normaliseOne(raw: unknown): FriendSuggestion | null {
  let row = asObject(raw);
  // `returns setof jsonb` may arrive wrapped in a single column, e.g. { suggest_friends: {...} }.
  if (row && !('profile' in row)) {
    const values = Object.values(row);
    row = values.length === 1 ? asObject(values[0]) : null;
  }
  if (!row) return null;
  const profile = asObject(row.profile) as Profile | null;
  if (!profile || typeof profile.id !== 'string' || !profile.username) return null;
  return {
    profile: { ...profile, languages: Array.isArray(profile.languages) ? profile.languages : [] },
    games: Array.isArray(row.games) ? row.games.filter((g): g is string => typeof g === 'string') : [],
    mutual_friends: count(row.mutual_friends),
    shared_games: count(row.shared_games),
    teammate: row.teammate === true,
    chatted: row.chatted === true,
    same_region: row.same_region === true,
    same_language: row.same_language === true,
  };
}

export function normaliseSuggestions(data: unknown): FriendSuggestion[] {
  const list = Array.isArray(data) ? data : data == null ? [] : [data];
  return list.map(normaliseOne).filter((p): p is FriendSuggestion => p !== null);
}

/** The strongest reason to add someone, as one short line. */
export function suggestionReason(s: FriendSuggestion, gameName: (id: string) => string | undefined): string {
  if (s.mutual_friends > 0) return s.mutual_friends === 1 ? '1 mutual friend' : `${s.mutual_friends} mutual friends`;
  if (s.teammate) return 'On your team';
  if (s.chatted) return "You've chatted";
  if (s.shared_games > 1) return `${s.shared_games} games in common`;
  if (s.shared_games === 1) {
    const name = s.games[0] ? gameName(s.games[0]) : undefined;
    return name ? `Also plays ${name}` : '1 game in common';
  }
  if (s.same_language) return 'Speaks your language';
  if (s.same_region && s.profile.region) return `Also in ${regionLabel(s.profile.region as Region)}`;
  return 'New on Vinq';
}

export async function fetchSuggestions(limit = 12): Promise<FriendSuggestion[]> {
  const { data, error } = await supabase.rpc('suggest_friends', { p_limit: limit });
  if (error) throw error;
  return normaliseSuggestions(data);
}

// ── Dismissed (on this device) ───────────────────────────────────────────────
const DISMISSED_MAX = 200;
const key = (myId: string) => `vinq.friends.dismissedSuggestions.${myId}`;

export function parseDismissed(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const v = JSON.parse(raw) as unknown;
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(-DISMISSED_MAX) : [];
  } catch {
    return [];
  }
}

/**
 * Suggestions for the Friends screen, minus the ones dismissed on this device.
 * `loading` is true until the first answer; `reload` refetches (pull to refresh).
 */
export function useFriendSuggestions(myId: string | null) {
  const [items, setItems] = useState<FriendSuggestion[]>([]);
  const [dismissed, setDismissed] = useState<string[]>([]);
  const [loadedFor, setLoadedFor] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const req = useRef(0);

  const reload = useCallback((): Promise<void> => {
    if (!myId) return Promise.resolve();
    const id = ++req.current;
    return Promise.all([fetchSuggestions(), AsyncStorage.getItem(key(myId)).catch(() => null)]).then(
      ([rows, raw]) => {
        if (id !== req.current) return;
        setItems(rows);
        setDismissed(parseDismissed(raw));
        setError(null);
        setLoadedFor(myId);
      },
      (e: unknown) => {
        if (id !== req.current) return;
        setError(errorMessage(e));
        setLoadedFor(myId);
      },
    );
  }, [myId]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const dismiss = useCallback(
    (playerId: string) => {
      if (!myId) return;
      setDismissed((cur) => {
        const next = [...cur.filter((x) => x !== playerId), playerId].slice(-DISMISSED_MAX);
        void AsyncStorage.setItem(key(myId), JSON.stringify(next)).catch(() => undefined);
        return next;
      });
    },
    [myId],
  );

  const hidden = new Set(dismissed);
  return {
    items: items.filter((s) => !hidden.has(s.profile.id)),
    loading: !!myId && loadedFor !== myId,
    error,
    reload,
    dismiss,
  };
}
