// Device-local memory of which players the duo finder has already shown me, per game, so a new
// scan gives someone different. Kept in memory for instant rescans and saved to AsyncStorage so
// it survives restarts. Best-effort: storage errors are ignored.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { markSeen, parseSeen } from './rotation';

const key = (uid: string, gameId: string) => `gg.duoSeen.v1.${uid}.${gameId}`;
const cache = new Map<string, string[]>();

export async function readSeen(uid: string, gameId: string): Promise<string[]> {
  const k = key(uid, gameId);
  const hit = cache.get(k);
  if (hit) return hit;
  const list = parseSeen(await AsyncStorage.getItem(k).catch(() => null));
  if (!cache.has(k)) cache.set(k, list); // a recordSeen that raced this read wins
  return cache.get(k) ?? list;
}

/** Marks a player as just shown for this game. */
export async function recordSeen(uid: string, gameId: string, playerId: string): Promise<void> {
  const k = key(uid, gameId);
  const next = markSeen(await readSeen(uid, gameId), playerId);
  cache.set(k, next);
  await AsyncStorage.setItem(k, JSON.stringify(next)).catch(() => undefined);
}

/** Test helper: forget the in-memory copy. */
export function resetSeenCacheForTests(): void {
  cache.clear();
}
