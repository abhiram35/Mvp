// Settings → Theme → Animated effects. Saved on the phone, on by default. The effects also stay off
// while the system's Reduce Motion / Remove Animations setting is on.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSyncExternalStore } from 'react';
import { useReducedMotion } from '../../features/duo/motion';

const KEY = 'gg.fx';
let on = true;
let loading = false;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  if (!loading) {
    loading = true;
    AsyncStorage.getItem(KEY)
      .then((v) => {
        if (v === 'off') {
          on = false;
          emit();
        }
      })
      .catch(() => undefined);
  }
  return () => listeners.delete(listener);
}
const get = () => on;

/** The player's own switch (for the settings screen). */
export function useFxSetting(): [boolean, (next: boolean) => void] {
  return [useSyncExternalStore(subscribe, get, get), setFxOn];
}

export function setFxOn(next: boolean): void {
  if (next === on) return;
  on = next;
  AsyncStorage.setItem(KEY, next ? 'on' : 'off').catch(() => undefined);
  emit();
}

/** true when effects may play: the switch is on and the system doesn't ask for less motion. */
export function useFxOn(): boolean {
  const mine = useSyncExternalStore(subscribe, get, get);
  const reduced = useReducedMotion();
  return mine && !reduced;
}
