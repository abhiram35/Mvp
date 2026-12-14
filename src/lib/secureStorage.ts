// Supabase auth-session storage for native. The session (access + refresh token) is a secret, so it
// lives in the iOS Keychain / Android Keystore via expo-secure-store instead of plain AsyncStorage.
//
// SecureStore warns above ~2 KB per value and the session JSON is bigger, so values are split into
// byte-bounded chunks: `<key>` holds a small manifest ("chunks:N"), `<key>.0 … <key>.N-1` hold the data.
// A session saved by an older version in AsyncStorage is moved over on first read, so nobody is signed out.
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';

/** Max UTF-8 bytes per SecureStore entry (the documented soft limit is 2048). */
export const CHUNK_BYTES = 1800;
const MANIFEST_PREFIX = 'chunks:';

export interface KeyValueStore {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
}

export interface SecureBackend extends KeyValueStore {
  isAvailable(): Promise<boolean>;
}

function utf8Length(cp: number): number {
  return cp < 0x80 ? 1 : cp < 0x800 ? 2 : cp < 0x10000 ? 3 : 4;
}

/** Splits `value` into pieces of at most `maxBytes` UTF-8 bytes, never cutting a character in half. */
export function chunkString(value: string, maxBytes: number = CHUNK_BYTES): string[] {
  const chunks: string[] = [];
  let current = '';
  let bytes = 0;
  for (const ch of value) {
    const n = utf8Length(ch.codePointAt(0) ?? 0);
    if (bytes + n > maxBytes) {
      chunks.push(current);
      current = '';
      bytes = 0;
    }
    current += ch;
    bytes += n;
  }
  if (current.length > 0 || chunks.length === 0) chunks.push(current);
  return chunks;
}

function parseManifest(raw: string | null): number | null {
  if (!raw || !raw.startsWith(MANIFEST_PREFIX)) return null;
  const n = Number(raw.slice(MANIFEST_PREFIX.length));
  return Number.isInteger(n) && n >= 1 && n <= 1000 ? n : null;
}

export function createSecureSessionStorage(secure: SecureBackend, legacy: KeyValueStore): KeyValueStore {
  let availability: Promise<boolean> | null = null;
  const available = () => (availability ??= secure.isAvailable().catch(() => false));

  async function readChunked(key: string): Promise<string | null> {
    const count = parseManifest(await secure.getItem(key));
    if (count === null) return null;
    const parts: string[] = [];
    for (let i = 0; i < count; i++) {
      const part = await secure.getItem(`${key}.${i}`);
      if (part === null) return null; // torn write: treat as signed out rather than hand back garbage
      parts.push(part);
    }
    return parts.join('');
  }

  async function removeChunks(key: string, from: number, to: number) {
    for (let i = from; i < to; i++) await secure.removeItem(`${key}.${i}`).catch(() => undefined);
  }

  async function writeChunked(key: string, value: string) {
    const previous = parseManifest(await secure.getItem(key).catch(() => null)) ?? 0;
    const chunks = chunkString(value);
    // Data first, manifest last: a crash mid-write leaves the old manifest pointing at readable chunks.
    for (let i = 0; i < chunks.length; i++) await secure.setItem(`${key}.${i}`, chunks[i] ?? '');
    await secure.setItem(key, `${MANIFEST_PREFIX}${chunks.length}`);
    await removeChunks(key, chunks.length, previous);
  }

  // Every operation runs one at a time: otherwise a token refresh (setItem) could land between the
  // migration's "secure copy is empty" check and its write, and the stale legacy session would
  // overwrite the fresh one.
  let queue: Promise<unknown> = Promise.resolve();
  function serial<T>(op: () => Promise<T>): Promise<T> {
    const run = queue.then(op, op);
    queue = run.catch(() => undefined);
    return run;
  }

  const ops: KeyValueStore = {
    async getItem(key) {
      if (!(await available())) return legacy.getItem(key);
      const stored = await readChunked(key).catch(() => null);
      if (stored !== null) return stored;
      // First run after the upgrade: move the old plaintext session into secure storage.
      const old = await legacy.getItem(key);
      if (old === null) return null;
      try {
        await writeChunked(key, old);
        if ((await readChunked(key)) === old) await legacy.removeItem(key);
      } catch {
        // Keep the legacy copy; the user stays signed in and we retry next launch.
      }
      return old;
    },
    async setItem(key, value) {
      if (!(await available())) return legacy.setItem(key, value);
      await writeChunked(key, value);
      await legacy.removeItem(key).catch(() => undefined); // never leave a plaintext copy behind
    },
    async removeItem(key) {
      await legacy.removeItem(key).catch(() => undefined);
      if (!(await available())) return;
      const count = parseManifest(await secure.getItem(key).catch(() => null)) ?? 0;
      await secure.removeItem(key).catch(() => undefined);
      await removeChunks(key, 0, count);
    },
  };

  return {
    getItem: (key) => serial(() => ops.getItem(key)),
    setItem: (key, value) => serial(() => ops.setItem(key, value)),
    removeItem: (key) => serial(() => ops.removeItem(key)),
  };
}

const expoSecureBackend: SecureBackend = {
  isAvailable: () => SecureStore.isAvailableAsync(),
  getItem: (key) => SecureStore.getItemAsync(key),
  // AFTER_FIRST_UNLOCK so the token can refresh in the background (push handling, background fetch).
  setItem: (key, value) => SecureStore.setItemAsync(key, value, { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK }),
  removeItem: (key) => SecureStore.deleteItemAsync(key),
};

export const secureSessionStorage: KeyValueStore = createSecureSessionStorage(expoSecureBackend, AsyncStorage);
