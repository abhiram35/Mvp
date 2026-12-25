// Loading and saving the "Safety & content" preferences and the filter word list, cached on the
// phone so the filter and the covers keep working offline.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect } from 'react';
import { onReconnect } from '../../lib/network';
import {
  getSafetySnapshot,
  parseSafetyPrefs,
  setFilterWords,
  setSafetyAccount,
  setSavedSafety,
  type SafetyPrefs,
} from '../../lib/safety';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../providers/AuthProvider';

const prefsKey = (uid: string) => `vinq.safety.${uid}`;
const WORDS_KEY = 'vinq.safety.words';

async function readJson(key: string): Promise<unknown> {
  try {
    const raw = await AsyncStorage.getItem(key);
    return raw ? (JSON.parse(raw) as unknown) : null;
  } catch {
    return null;
  }
}

const write = (key: string, value: unknown) => AsyncStorage.setItem(key, JSON.stringify(value)).catch(() => undefined);

/** The row shape the server answers with, so one parser reads both. */
const toRow = (p: SafetyPrefs) => ({
  filter_language: p.filterLanguage,
  show_sensitive: p.showSensitive,
  dm_policy: p.dmPolicy,
  age_band: p.band,
});

/** Cached answer first, then the server's. Offline or not deployed yet: the cache stays. */
export async function loadSafetyPrefs(uid: string): Promise<boolean> {
  const cached = parseSafetyPrefs(await readJson(prefsKey(uid)));
  if (cached && !getSafetySnapshot().saved) setSavedSafety(uid, cached);
  const { data, error } = await supabase.rpc('get_safety_prefs');
  const fresh = error ? null : parseSafetyPrefs(data);
  if (!fresh) return false;
  setSavedSafety(uid, fresh);
  await write(prefsKey(uid), toRow(fresh));
  return true;
}

const words = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((w): w is string => typeof w === 'string' && w.length > 0) : [];

export async function loadFilterWords(): Promise<void> {
  const cached = words(await readJson(WORDS_KEY));
  if (cached.length) setFilterWords(cached);
  const { data, error } = await supabase.rpc('get_filter_words');
  const fresh = error ? [] : words(data);
  if (!fresh.length) return;
  setFilterWords(fresh);
  await write(WORDS_KEY, fresh);
}

export type SafetyChange = Partial<Pick<SafetyPrefs, 'filterLanguage' | 'showSensitive' | 'dmPolicy'>>;

/**
 * Saves one change (the server leaves what isn't sent as it was). Shows it at once and takes it
 * back if the server refuses or can't be reached.
 */
export async function saveSafetyPrefs(change: SafetyChange): Promise<void> {
  const { userId, saved, safety } = getSafetySnapshot();
  if (!userId) return;
  setSavedSafety(userId, { ...(saved ?? safety), ...change });
  const { data, error } = await supabase.rpc('set_safety_prefs', {
    ...(change.filterLanguage === undefined ? {} : { p_filter_language: change.filterLanguage }),
    ...(change.showSensitive === undefined ? {} : { p_show_sensitive: change.showSensitive }),
    ...(change.dmPolicy === undefined ? {} : { p_dm_policy: change.dmPolicy }),
  });
  if (error) {
    setSavedSafety(userId, saved);
    throw error;
  }
  const fresh = parseSafetyPrefs(data);
  if (!fresh) return;
  setSavedSafety(userId, fresh);
  await write(prefsKey(userId), toRow(fresh));
}

/** Keeps the store in step with the signed-in player. Renders nothing. */
export function SafetySync(): null {
  const { session, age } = useAuth();
  const uid = session?.user.id ?? null;
  const band = age.band;

  useEffect(() => {
    setSafetyAccount(uid, band);
    if (!uid) return;
    const load = () => {
      void loadSafetyPrefs(uid).catch(() => undefined);
      void loadFilterWords().catch(() => undefined);
    };
    load();
    return onReconnect(load);
  }, [uid, band]);

  return null;
}
