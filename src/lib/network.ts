// Connectivity, shared app-wide. One NetInfo subscription feeds the offline banner and every
// data hook that wants to retry when the network returns.
import NetInfo, { type NetInfoState } from '@react-native-community/netinfo';

type Listener = (online: boolean) => void;

/** `isInternetReachable` is null while unknown - treat unknown as online so we never block on a guess. */
export function isOnlineState(state: Pick<NetInfoState, 'isConnected' | 'isInternetReachable'>): boolean {
  return state.isConnected !== false && state.isInternetReachable !== false;
}

let online = true;
let unsubscribe: (() => void) | null = null;
const listeners = new Set<Listener>();

function ensureSubscribed() {
  if (unsubscribe) return;
  unsubscribe = NetInfo.addEventListener((state) => {
    const next = isOnlineState(state);
    if (next === online) return;
    online = next;
    for (const l of [...listeners]) l(next);
  });
}

export function getOnline(): boolean {
  return online;
}

/** Calls `cb` on every offline/online flip. Returns an unsubscribe function. */
export function subscribeOnline(cb: Listener): () => void {
  listeners.add(cb);
  ensureSubscribed();
  return () => {
    listeners.delete(cb);
    if (listeners.size === 0 && unsubscribe) {
      unsubscribe();
      unsubscribe = null;
    }
  };
}

/** Calls `cb` each time the device goes from offline to online. */
export function onReconnect(cb: () => void): () => void {
  return subscribeOnline((isOnline) => {
    if (isOnline) cb();
  });
}

/** Test helper: forget the cached state. */
export function __resetNetworkForTests() {
  online = true;
  listeners.clear();
  unsubscribe?.();
  unsubscribe = null;
}
