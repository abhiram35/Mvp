import type { Session } from '@supabase/supabase-js';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';
import { completeAge, loadAgeStatus } from '../features/age/api';
import { gateFor, type Gate } from '../features/age/logic';
import { getAgeStatus, registerAgeRefresh, setAgeStatus, UNKNOWN_AGE, type AgeStatus } from '../lib/ageGate';
import { onReconnect } from '../lib/network';
import { isMissingFunction } from '../lib/paging';
import { PUBLIC_PROFILE_COLUMNS } from '../lib/profileColumns';
import { isSupabaseConfigured, supabase } from '../lib/supabase';
import type { Profile } from '../lib/types';

interface AuthState {
  /** true until the stored session (and profile, if any) has been loaded */
  initializing: boolean;
  session: Session | null;
  /** null when signed out OR when signed in but onboarding is not finished */
  profile: Profile | null;
  /** Age band and parental consent (server-enforced; see lib/ageGate). */
  age: AgeStatus;
  /** Which part of the app the player may reach. */
  gate: Gate;
  /** Re-fetch the current user's profile row and age status (call after onboarding / edits). */
  refreshProfile: () => Promise<void>;
  /** The age step (birth month + year). Throws 'under_13' or a network error. */
  completeAgeStep: (year: number, month: number) => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

interface Snapshot {
  session: Session | null;
  profile: Profile | null;
  age: AgeStatus;
}

const SIGNED_OUT: Snapshot = { session: null, profile: null, age: UNKNOWN_AGE };
/** How often returning to the app re-reads a teen's consent (a parent may have turned access off). */
const TEEN_RECHECK_MS = 60_000;

/** get_my_profile() returns the caller's whole row as jsonb (object, JSON string or one-element array). */
export function parseMyProfile(data: unknown): Profile | null {
  let v: unknown = Array.isArray(data) ? data[0] : data;
  if (typeof v === 'string') {
    try {
      v = JSON.parse(v) as unknown;
    } catch {
      return null;
    }
  }
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return null;
  const row = v as Partial<Profile>;
  return typeof row.id === 'string' && row.id ? (row as Profile) : null;
}

async function fetchProfile(userId: string): Promise<Profile | null> {
  // My own profile (all own columns) comes from an RPC, so the table itself never has to be
  // readable with select('*'). Before migration 0020 is deployed the RPC is missing: read the row directly.
  // A network blip must not look like "no profile yet" (that would send an existing player to
  // onboarding): retry a few times, then fall back to reading the public columns of the own row.
  for (let attempt = 0; attempt < 3; attempt++) {
    const rpc = await supabase.rpc('get_my_profile');
    if (!rpc.error) return parseMyProfile(rpc.data);
    if (isMissingFunction(rpc.error)) break;
    await new Promise((resolve) => setTimeout(resolve, 400 * 3 ** attempt));
  }
  const { data, error } = await supabase.from('profiles').select(PUBLIC_PROFILE_COLUMNS).eq('id', userId).maybeSingle();
  // On error treat as "no profile" so the app never hangs on a spinner; onboarding's
  // createProfile falls back to an update if the row actually exists.
  if (error) return null;
  return (data as Profile | null) ?? null;
}

/** Profile and age status together, and publish the latter for code outside React. */
async function fetchAccount(userId: string): Promise<{ profile: Profile | null; age: AgeStatus }> {
  const profile = await fetchProfile(userId);
  return { profile, age: await loadAgeStatus(userId, profile) };
}

export function AuthProvider({ children }: { children: ReactNode }) {
  // undefined = still loading the stored session. Session and profile are published
  // together, so the router guard never sees "signed in, no profile" for a user who
  // already has one (which would flash onboarding).
  const [snap, setSnap] = useState<Snapshot | undefined>(isSupabaseConfigured ? undefined : SIGNED_OUT);
  const currentUserId = useRef<string | null>(null);
  const latestSession = useRef<Session | null>(null);
  /** The user id whose profile has finished loading into `snap`. */
  const readyFor = useRef<string | null>(null);

  /** Publish a new session, loading its profile first when the user changed. */
  const applySession = useCallback(async (next: Session | null) => {
    const uid = next?.user.id ?? null;
    const changedUser = uid !== currentUserId.current;
    currentUserId.current = uid;
    latestSession.current = next;
    if (!uid) {
      readyFor.current = null;
      setAgeStatus(null, UNKNOWN_AGE);
      setSnap(SIGNED_OUT);
      return;
    }
    if (!changedUser) {
      // Token refresh / duplicate event: swap the session, keep the profile. If the
      // profile is still loading, the pending load publishes latestSession itself.
      if (readyFor.current === uid) setSnap((prev) => ({ session: next, profile: prev?.profile ?? null, age: prev?.age ?? UNKNOWN_AGE }));
      return;
    }
    readyFor.current = null;
    setAgeStatus(uid, UNKNOWN_AGE); // never carry the previous player's status over
    const account = await fetchAccount(uid);
    if (currentUserId.current !== uid) return; // signed out / switched meanwhile
    readyFor.current = uid;
    setAgeStatus(uid, account.age);
    setSnap({ session: latestSession.current, ...account });
  }, []);

  useEffect(() => {
    if (!isSupabaseConfigured) return;
    let active = true;
    supabase.auth
      .getSession()
      .then(({ data }) => {
        if (active) void applySession(data.session);
      })
      .catch(() => {
        if (active) void applySession(null);
      });
    const { data: sub } = supabase.auth.onAuthStateChange((_event, next) => {
      // Defer so the profile query doesn't run inside the auth callback.
      setTimeout(() => {
        if (active) void applySession(next);
      }, 0);
    });
    return () => {
      active = false;
      sub.subscription.unsubscribe();
    };
  }, [applySession]);

  const refreshProfile = useCallback(async () => {
    const uid = currentUserId.current;
    if (!uid) return;
    const account = await fetchAccount(uid);
    if (currentUserId.current !== uid) return;
    // A failed re-read (offline) must not throw away what we already know.
    const age = account.age.source === 'unknown' ? getAgeStatus() : account.age;
    setAgeStatus(uid, age);
    setSnap((prev) => (prev ? { ...prev, profile: account.profile ?? prev.profile, age } : prev));
  }, []);

  const completeAgeStep = useCallback(
    async (year: number, month: number) => {
      const uid = currentUserId.current;
      if (!uid) return;
      const age = await completeAge(uid, year, month);
      if (currentUserId.current !== uid) return;
      setAgeStatus(uid, age);
      setSnap((prev) => (prev ? { ...prev, age } : prev));
      await refreshProfile();
    },
    [refreshProfile],
  );

  // Re-read when the server refuses something for age reasons, when the network returns after we
  // couldn't find out, and (teens only) when the app comes back to the foreground.
  const age = snap?.age ?? UNKNOWN_AGE;
  useEffect(() => registerAgeRefresh(() => void refreshProfile()), [refreshProfile]);
  useEffect(() => {
    if (age.source !== 'unknown' && age.source !== 'cache' && age.source !== 'local') return;
    return onReconnect(() => void refreshProfile());
  }, [age.source, refreshProfile]);
  useEffect(() => {
    if (age.band !== 'teen') return;
    let last = Date.now();
    const sub = AppState.addEventListener('change', (state) => {
      if (state !== 'active' || Date.now() - last < TEEN_RECHECK_MS) return;
      last = Date.now();
      void refreshProfile();
    });
    return () => sub.remove();
  }, [age.band, refreshProfile]);

  const signOut = useCallback(async () => {
    // Sign out locally even if the network request fails.
    const { error } = await supabase.auth.signOut();
    if (error) await supabase.auth.signOut({ scope: 'local' });
  }, []);

  const value = useMemo<AuthState>(
    () => ({
      initializing: snap === undefined,
      session: snap?.session ?? null,
      profile: snap?.profile ?? null,
      age: snap?.age ?? UNKNOWN_AGE,
      gate: gateFor({ signedIn: !!snap?.session, hasProfile: !!snap?.profile, age: snap?.age ?? UNKNOWN_AGE }),
      refreshProfile,
      completeAgeStep,
      signOut,
    }),
    [snap, refreshProfile, completeAgeStep, signOut],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
  return ctx;
}

/** Convenience: the signed-in user's id. Only use on screens behind the signed-in guard. */
export function useUserId(): string {
  const { session } = useAuth();
  return session?.user.id ?? '';
}
