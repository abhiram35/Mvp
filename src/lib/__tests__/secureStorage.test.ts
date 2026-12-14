import { CHUNK_BYTES, chunkString, createSecureSessionStorage, type KeyValueStore, type SecureBackend } from '../secureStorage';

function memory(): KeyValueStore & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    getItem: async (k) => map.get(k) ?? null,
    setItem: async (k, v) => void map.set(k, v),
    removeItem: async (k) => void map.delete(k),
  };
}
function backend(available = true) {
  const m = memory();
  const b: SecureBackend & { map: Map<string, string> } = { ...m, isAvailable: async () => available };
  return b;
}

const KEY = 'sb-abc-auth-token';
const session = JSON.stringify({ access_token: 'a'.repeat(900), refresh_token: 'r'.repeat(40), user: { name: '\u{1F3AE}'.repeat(600) } });

describe('chunkString', () => {
  it('round-trips and keeps every chunk within the byte limit, even with multi-byte characters', () => {
    const chunks = chunkString(session);
    expect(chunks.join('')).toBe(session);
    for (const c of chunks) expect(new TextEncoder().encode(c).length).toBeLessThanOrEqual(CHUNK_BYTES);
    expect(chunks.length).toBeGreaterThan(1);
  });
  it('returns one empty chunk for an empty string', () => {
    expect(chunkString('')).toEqual(['']);
  });
});

describe('secure session storage', () => {
  it('stores large values in chunks and reads them back', async () => {
    const secure = backend();
    const store = createSecureSessionStorage(secure, memory());
    await store.setItem(KEY, session);
    expect(secure.map.get(KEY)).toMatch(/^chunks:\d+$/);
    for (const v of secure.map.values()) expect(new TextEncoder().encode(v).length).toBeLessThanOrEqual(CHUNK_BYTES);
    expect(await store.getItem(KEY)).toBe(session);
  });

  it('migrates a session from AsyncStorage on first read and removes the plaintext copy', async () => {
    const secure = backend();
    const legacy = memory();
    legacy.map.set(KEY, session);
    const store = createSecureSessionStorage(secure, legacy);
    expect(await store.getItem(KEY)).toBe(session);
    expect(legacy.map.has(KEY)).toBe(false);
    expect(await store.getItem(KEY)).toBe(session); // now served from secure storage
  });

  it('keeps the legacy copy (user stays signed in) when secure writes fail', async () => {
    const secure = backend();
    secure.setItem = async () => {
      throw new Error('keychain locked');
    };
    const legacy = memory();
    legacy.map.set(KEY, session);
    const store = createSecureSessionStorage(secure, legacy);
    expect(await store.getItem(KEY)).toBe(session);
    expect(legacy.map.get(KEY)).toBe(session);
  });

  it('removes stale chunks when the value shrinks and everything on removeItem', async () => {
    const secure = backend();
    const store = createSecureSessionStorage(secure, memory());
    await store.setItem(KEY, session);
    await store.setItem(KEY, 'small');
    expect([...secure.map.keys()].sort()).toEqual([KEY, `${KEY}.0`]);
    expect(await store.getItem(KEY)).toBe('small');
    await store.removeItem(KEY);
    expect(secure.map.size).toBe(0);
    expect(await store.getItem(KEY)).toBeNull();
  });

  it('treats a torn write as signed out instead of returning garbage', async () => {
    const secure = backend();
    const store = createSecureSessionStorage(secure, memory());
    await store.setItem(KEY, session);
    secure.map.delete(`${KEY}.1`);
    expect(await store.getItem(KEY)).toBeNull();
  });

  it('falls back to AsyncStorage when secure storage is unavailable', async () => {
    const legacy = memory();
    const store = createSecureSessionStorage(backend(false), legacy);
    await store.setItem(KEY, 'v');
    expect(legacy.map.get(KEY)).toBe('v');
    expect(await store.getItem(KEY)).toBe('v');
  });
});

describe('secure session storage: concurrency', () => {
  it('a token refresh during the legacy migration is never overwritten by the stale session', async () => {
    const secure = backend();
    const legacy = memory();
    legacy.map.set(KEY, 'stale-session');
    const store = createSecureSessionStorage(secure, legacy);
    // Fire both without awaiting: the refresh must win because operations run one at a time.
    const read = store.getItem(KEY);
    const write = store.setItem(KEY, 'fresh-session');
    expect(await read).toBe('stale-session');
    await write;
    expect(await store.getItem(KEY)).toBe('fresh-session');
    expect(legacy.map.has(KEY)).toBe(false);
  });
  it('keeps working after an operation fails', async () => {
    const secure = backend();
    let fail = true;
    const flaky: SecureBackend = {
      ...secure,
      setItem: async (k, v) => {
        if (fail) throw new Error('keystore busy');
        return secure.setItem(k, v);
      },
    };
    const store = createSecureSessionStorage(flaky, memory());
    await expect(store.setItem(KEY, 'x')).rejects.toThrow('keystore busy');
    fail = false;
    await store.setItem(KEY, 'y');
    expect(await store.getItem(KEY)).toBe('y');
  });
});
