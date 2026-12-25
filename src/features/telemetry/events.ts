// Product events into `app_events` (client may insert only ClientEventName rows for itself).
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect } from 'react';
import { AppState } from 'react-native';
import { telemetryAllowed } from '../../lib/ageGate';
import { isSupabaseConfigured, supabase } from '../../lib/supabase';
import type { BuiltInThemeId, ThemeId } from '../../theme';
import type { ClientEventName } from '../../lib/types';

async function sendEvent(name: ClientEventName, props?: Record<string, unknown>): Promise<boolean> {
  if (!isSupabaseConfigured) return false;
  try {
    const { data } = await supabase.auth.getSession();
    const uid = data.session?.user.id;
    if (!uid) return false;
    // Nothing is collected about under-18s (or anyone whose age we don't know yet).
    if (!(await telemetryAllowed(uid))) return false;
    const { error } = await supabase.from('app_events').insert({ profile_id: uid, name, props: props ?? {} });
    return !error;
  } catch {
    return false; // best-effort
  }
}

/**
 * Log a client event for the signed-in player. Best-effort, never throws, no-op when signed out.
 * Keep props tiny and free of personal data.
 */
export function logEvent(name: ClientEventName, props?: Record<string, unknown>): void {
  void sendEvent(name, props);
}

const onceInFlight = new Set<string>();

/**
 * Funnel events that must count once per player per device ("first_clip_posted"): the flag is only
 * stored after the insert succeeded, so a failed attempt is retried the next time.
 */
export function logEventOnce(name: ClientEventName, props?: Record<string, unknown>): void {
  if (!isSupabaseConfigured || onceInFlight.has(name)) return;
  onceInFlight.add(name);
  void (async () => {
    try {
      const { data } = await supabase.auth.getSession();
      const uid = data.session?.user.id;
      if (!uid) return;
      const key = `gg.telemetry.once.${name}.${uid}`;
      if (await AsyncStorage.getItem(key).catch(() => null)) return;
      if (await sendEvent(name, props)) await AsyncStorage.setItem(key, '1').catch(() => undefined);
    } finally {
      onceInFlight.delete(name);
    }
  })();
}

/** Call once when onboarding finishes successfully (after the profile row is created). */
export function logOnboardingCompleted(): void {
  logEvent('onboarding_completed');
}

// ── Funnel (docs: sign-up → onboarding → first duo / clip / scrim → party) ───────
/** Sign-up finished and the player reached onboarding (works for email-confirm flows too). */
export const logSignUpCompleted = () => logEventOnce('sign_up_completed');
export const logFirstDuoQueue = () => logEventOnce('first_duo_queue');
export const logFirstClipPosted = () => logEventOnce('first_clip_posted');
export const logFirstScrimJoined = () => logEventOnce('first_scrim_joined');
/** Every time a player creates a party (inviting while solo). */
export const logPartyCreated = () => logEvent('party_created');
/** A "Start here" card action was tapped. `action` is a fixed id, never user text. */
export const logStartHereActionTapped = (action: 'duo' | 'join' | 'clip') => logEvent('start_here_action_tapped', { action });

/** Call when the player picks a theme. Custom themes are logged as 'custom' (their ids are private). */
export function logThemeChanged(themeId: ThemeId): void {
  const theme: BuiltInThemeId | 'custom' = themeId.startsWith('custom:') ? 'custom' : (themeId as BuiltInThemeId);
  logEvent('theme_changed', { theme });
}

// ── app_open ────────────────────────────────────────────────────────────────
const APP_OPEN_MIN_GAP_MS = 30 * 60 * 1000;
const LAST_OPEN_KEY = 'gg.telemetry.lastAppOpen';
let lastOpenAt: number | null = null;
let checking = false;

async function maybeLogAppOpen(): Promise<void> {
  if (!isSupabaseConfigured || checking) return;
  checking = true;
  try {
    const { data } = await supabase.auth.getSession();
    if (!data.session) return; // only when signed in
    if (lastOpenAt === null) {
      const stored = await AsyncStorage.getItem(LAST_OPEN_KEY).catch(() => null);
      const n = stored ? Number(stored) : NaN;
      lastOpenAt = Number.isFinite(n) ? n : 0;
    }
    const now = Date.now();
    if (now - lastOpenAt < APP_OPEN_MIN_GAP_MS) return;
    lastOpenAt = now;
    AsyncStorage.setItem(LAST_OPEN_KEY, String(now)).catch(() => undefined);
    logEvent('app_open');
  } catch {
    // best-effort
  } finally {
    checking = false;
  }
}

/**
 * Logs `app_open` on mount, on sign-in, and when the app returns to the foreground — at most once
 * every 30 minutes, and only while signed in. Mount once near the root (inside SafeAreaProvider is fine;
 * it does not need the theme or auth providers).
 */
export function useAppOpenTracking(): void {
  useEffect(() => {
    if (!isSupabaseConfigured) return;
    void maybeLogAppOpen();
    const appSub = AppState.addEventListener('change', (state) => {
      if (state === 'active') void maybeLogAppOpen();
    });
    const { data: authSub } = supabase.auth.onAuthStateChange((event) => {
      // Defer so the insert doesn't run inside the auth callback.
      if (event === 'SIGNED_IN') setTimeout(() => void maybeLogAppOpen(), 0);
    });
    return () => {
      appSub.remove();
      authSub.subscription.unsubscribe();
    };
  }, []);
}
