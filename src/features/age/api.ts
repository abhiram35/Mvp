// Age step RPCs (migration 0021) and the small offline caches around them.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { UNKNOWN_AGE, type AgeBand, type AgeStatus } from '../../lib/ageGate';
import { isMissingFunction } from '../../lib/paging';
import { supabase } from '../../lib/supabase';
import { ageFromProfile, parseAgeResult, parseAgeStatus, TERMS_VERSION, type Refusal } from './logic';

async function call(fn: string, args?: Record<string, unknown>): Promise<unknown> {
  const { data, error } = await (args ? supabase.rpc(fn, args) : supabase.rpc(fn));
  if (error) throw error;
  return data;
}

const statusKey = (uid: string) => `vinq.age.${uid}`;
const pendingKey = (uid: string) => `vinq.age.pending.${uid}`;

const REFUSAL_KEY = 'vinq.age.refused';

async function readJson<T>(key: string): Promise<T | null> {
  try {
    const raw = await AsyncStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

async function rememberAge(uid: string, status: AgeStatus): Promise<void> {
  await AsyncStorage.setItem(statusKey(uid), JSON.stringify({ band: status.band })).catch(() => undefined);
}

/** An age step answered before the player card existed (the server stores nothing until it does). */
interface PendingAge {
  year: number;
  month: number;
  band: AgeBand;
}

async function submitAge(year: number, month: number) {
  const result = parseAgeResult(
    await call('complete_age_and_terms', { p_birth_year: year, p_birth_month: month, p_terms_version: TERMS_VERSION }),
  );
  if (!result) throw new Error('Something went wrong. Please try again.');
  return result;
}

/**
 * The age step. Records birth month + year and the accepted terms, or (no player card yet) has the
 * server check the age and keeps the answer on this phone until the card exists. Throws 'under_13'.
 */
export async function completeAge(uid: string, year: number, month: number): Promise<AgeStatus> {
  const { band, saved } = await submitAge(year, month);
  if (!saved) {
    const pending: PendingAge = { year, month, band };
    await AsyncStorage.setItem(pendingKey(uid), JSON.stringify(pending)).catch(() => undefined);
    return { band, source: 'local' };
  }
  await AsyncStorage.removeItem(pendingKey(uid)).catch(() => undefined);
  const status: AgeStatus = { band, source: 'server' };
  await rememberAge(uid, status);
  return status;
}

/** Stores a kept answer now that the player card exists. */
async function applyPending(uid: string, pending: PendingAge, hasProfile: boolean): Promise<AgeStatus> {
  if (hasProfile) {
    try {
      return await completeAge(uid, pending.year, pending.month);
    } catch {
      // offline: keep it and try again on the next read (the server answers 'age_required' until then)
    }
  }
  return { band: pending.band, source: 'local' };
}

/**
 * The player's age status. Uses the profile row when it carries it, else get_safety_prefs (players
 * without a profile yet, and teens: the server moves those who turned 18 to adult), else the last
 * answer seen on this phone, so offline never locks anyone out.
 */
export async function loadAgeStatus(uid: string, profileRow: object | null): Promise<AgeStatus> {
  const fromRow = ageFromProfile(profileRow);
  let status = fromRow?.band === 'teen' ? null : fromRow;
  if (!status) {
    try {
      status = parseAgeStatus(await call('get_safety_prefs'));
    } catch (e) {
      if (isMissingFunction(e)) return { band: null, source: 'unsupported' };
      if (/\bage_required\b/.test(String((e as { message?: unknown })?.message))) {
        status = { band: null, source: 'server' };
      } else {
        const saved = fromRow ?? (await readJson<Pick<AgeStatus, 'band'>>(statusKey(uid)));
        status = saved ? { band: saved.band, source: 'cache' } : UNKNOWN_AGE;
      }
    }
  }
  if (status.band === null) {
    const pending = await readJson<PendingAge>(pendingKey(uid));
    if (pending) return applyPending(uid, pending, !!profileRow);
  }
  if (status.source === 'server') await rememberAge(uid, status);
  return status;
}

export async function rememberRefusal(uid: string | null): Promise<void> {
  const refusal: Refusal = { at: Date.now(), uid };
  await AsyncStorage.setItem(REFUSAL_KEY, JSON.stringify(refusal)).catch(() => undefined);
}

export const readRefusal = () => readJson<Refusal>(REFUSAL_KEY);

/** Removes everything for an under-13 account. Throws if the server didn't delete it. */
export async function deleteUnderAgeAccount(uid: string): Promise<void> {
  try {
    await supabase.storage.from('avatars').remove([`${uid}/avatar.jpg`]);
  } catch {
    // never block deletion on storage cleanup
  }
  await call('delete_my_account');
  await AsyncStorage.multiRemove([statusKey(uid), pendingKey(uid)]).catch(() => undefined);
}
