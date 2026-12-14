// Device-local "Start here" progress (a duo search or a scrim request leaves no row the player can read).
// Keyed by user id. Best-effort: storage errors are ignored.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from '../../lib/supabase';
import { EMPTY_LOCAL, type StartHereLocal } from './logic';

const key = (uid: string) => `gg.startHere.v1.${uid}`;

export function parseLocal(raw: string | null | undefined): StartHereLocal {
  if (!raw) return EMPTY_LOCAL;
  try {
    const v = JSON.parse(raw) as Partial<StartHereLocal> | null;
    return { duoQueued: v?.duoQueued === true, scrimJoined: v?.scrimJoined === true, dismissed: v?.dismissed === true };
  } catch {
    return EMPTY_LOCAL;
  }
}

export async function readLocal(uid: string): Promise<StartHereLocal> {
  return parseLocal(await AsyncStorage.getItem(key(uid)).catch(() => null));
}

export async function markStartHere(field: keyof StartHereLocal, uidHint?: string): Promise<void> {
  try {
    const uid = uidHint || (await supabase.auth.getSession()).data.session?.user.id;
    if (!uid) return;
    const cur = await readLocal(uid);
    if (cur[field]) return;
    await AsyncStorage.setItem(key(uid), JSON.stringify({ ...cur, [field]: true }));
  } catch {
    // best-effort
  }
}
