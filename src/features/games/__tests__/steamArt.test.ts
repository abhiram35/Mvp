import AsyncStorage from '@react-native-async-storage/async-storage';
import { cachedSteamHeader, resolveSteamHeader } from '../steamArt';

const HASHED =
  'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/3768760/02b4d5a1/header_alt_assets_6.jpg?t=1796919836';

function respond(body: unknown, ok = true) {
  return Promise.resolve({ ok, json: () => Promise.resolve(body) } as Response);
}

describe('resolveSteamHeader', () => {
  const realFetch = globalThis.fetch;
  afterEach(() => {
    globalThis.fetch = realFetch;
  });

  it('looks a header up once, keeps it on the device, and shares a lookup in flight', async () => {
    const fetchMock = jest.fn(() => respond({ 3768760: { success: true, data: { header_image: HASHED } } }));
    globalThis.fetch = fetchMock as unknown as typeof fetch;
    const [a, b] = await Promise.all([resolveSteamHeader(3768760), resolveSteamHeader(3768760)]);
    expect(a).toBe(HASHED);
    expect(b).toBe(HASHED);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String((fetchMock.mock.calls[0] as unknown[])[0])).toBe(
      'https://store.steampowered.com/api/appdetails?appids=3768760&filters=basic',
    );
    expect(cachedSteamHeader(3768760)).toBe(HASHED);
    await resolveSteamHeader(3768760);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const saved = JSON.parse((await AsyncStorage.getItem('gg.steamArt.v1')) ?? '{}');
    expect(saved['3768760']).toBe(HASHED);
  });

  it('ignores addresses off Steam’s CDN and never throws', async () => {
    globalThis.fetch = jest.fn(() => respond({ 10: { success: true, data: { header_image: 'https://evil.example/x.jpg' } } })) as unknown as typeof fetch;
    expect(await resolveSteamHeader(10)).toBeNull();
    globalThis.fetch = jest.fn(() => Promise.reject(new Error('offline'))) as unknown as typeof fetch;
    expect(await resolveSteamHeader(11)).toBeNull();
    globalThis.fetch = jest.fn(() => respond({}, false)) as unknown as typeof fetch;
    expect(await resolveSteamHeader(12)).toBeNull();
    // A failed request (rate limit, offline) is retried later; a real "no art" answer is not.
    expect(cachedSteamHeader(11)).toBeUndefined();
    expect(cachedSteamHeader(12)).toBeUndefined();
    expect(cachedSteamHeader(10)).toBeNull();
  });

  it('refuses bad app ids without a request', async () => {
    const fetchMock = jest.fn();
    globalThis.fetch = fetchMock as unknown as typeof fetch;
    expect(await resolveSteamHeader(0)).toBeNull();
    expect(await resolveSteamHeader(-1)).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
