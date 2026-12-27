// The one-time welcome screen for new players: shown the first time they reach the app, within
// two days of creating their profile, once per account on this phone.
import AsyncStorage from '@react-native-async-storage/async-storage';

const NEW_FOR_MS = 2 * 24 * 60 * 60 * 1000;
const key = (uid: string) => `vinq.welcome.seen.${uid}`;

/** A profile created in the last two days counts as new. */
export function isNewPlayer(createdAt: string | null | undefined, now = Date.now()): boolean {
  const at = createdAt ? Date.parse(createdAt) : NaN;
  return Number.isFinite(at) && now - at >= 0 && now - at < NEW_FOR_MS;
}

export async function shouldShowWelcome(uid: string, createdAt: string | null | undefined): Promise<boolean> {
  if (!isNewPlayer(createdAt)) return false;
  try {
    return (await AsyncStorage.getItem(key(uid))) !== '1';
  } catch {
    return false;
  }
}

export function markWelcomeSeen(uid: string): void {
  void AsyncStorage.setItem(key(uid), '1').catch(() => undefined);
}
