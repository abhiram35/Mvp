import AsyncStorage from '@react-native-async-storage/async-storage';
import { useState } from 'react';
import { isSteamAppId, isSteamAssetUrl, pickHeaderImage, steamArtCandidates } from './art';

// Steam header art for any app id, including games whose art only has a hashed file name
// (most 2024+ releases). The fixed addresses are tried first; when both fail, the store's
// public appdetails endpoint says where the header lives. Found addresses are kept on the
// device so the lookup happens once per game.

const STORAGE_KEY = 'gg.steamArt.v1';
const MAX_CACHED = 300;
const LOOKUP_TIMEOUT_MS = 8000;

/** appid → header URL (string), or null when Steam had none this session. */
const memory = new Map<number, string | null>();
const inflight = new Map<number, Promise<string | null>>();
let hydrated: Promise<void> | null = null;

function hydrate(): Promise<void> {
  if (!hydrated) {
    hydrated = AsyncStorage.getItem(STORAGE_KEY)
      .then((raw) => {
        if (!raw) return;
        const parsed: unknown = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object') return;
        for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
          const id = Number(k);
          if (isSteamAppId(id) && isSteamAssetUrl(v) && !memory.has(id)) memory.set(id, v);
        }
      })
      .catch(() => undefined);
  }
  return hydrated;
}
// Read the saved addresses as soon as the app loads, so most images skip the lookup.
void hydrate();

function persist(): void {
  const found: Record<string, string> = {};
  let n = 0;
  // Newest last in a Map; keep the most recent MAX_CACHED.
  const entries = [...memory.entries()].filter((e): e is [number, string] => typeof e[1] === 'string');
  for (const [id, url] of entries.slice(-MAX_CACHED)) {
    found[String(id)] = url;
    n += 1;
  }
  if (n === 0) return;
  void AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(found)).catch(() => undefined);
}

/** A header address already known on this device (undefined = not looked up yet). */
export function cachedSteamHeader(appid: number): string | null | undefined {
  return memory.get(appid);
}

/** Asks the Steam store where an app's header art is. Never throws; null when there is none. */
export function resolveSteamHeader(appid: number): Promise<string | null> {
  if (!isSteamAppId(appid)) return Promise.resolve(null);
  const known = memory.get(appid);
  if (known !== undefined) return Promise.resolve(known);
  const running = inflight.get(appid);
  if (running) return running;

  const job = (async () => {
    await hydrate();
    const stored = memory.get(appid);
    if (stored !== undefined) return stored;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), LOOKUP_TIMEOUT_MS);
    try {
      const res = await fetch(`https://store.steampowered.com/api/appdetails?appids=${appid}&filters=basic`, {
        signal: controller.signal,
      });
      if (!res.ok) return null; // e.g. rate limited: try again next session
      const url = pickHeaderImage(await res.json(), appid);
      memory.set(appid, url);
      if (url) persist();
      return url;
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
      inflight.delete(appid);
    }
  })();
  inflight.set(appid, job);
  return job;
}

interface ArtState {
  appid: number | null;
  failed: string[];
  /** undefined: not looked up · null: Steam has none · string: the address it gave. */
  resolved: string | null | undefined;
  looking: boolean;
}

function fresh(appid: number | null): ArtState {
  return { appid, failed: [], resolved: appid ? cachedSteamHeader(appid) : null, looking: false };
}

/**
 * The best Steam header URL to show for an app id right now, and the onError to wire to the
 * image. `url` is null while looking it up and when Steam has no art (show a tile then).
 */
export function useSteamArt(appid: number | null | undefined): { url: string | null; onError: () => void } {
  const id = isSteamAppId(appid) ? appid : null;
  const [state, setState] = useState<ArtState>(() => fresh(id));
  const cur = state.appid === id ? state : fresh(id);

  const candidates = id ? [...(cur.resolved ? [cur.resolved] : []), ...steamArtCandidates(id)] : [];
  const url = candidates.find((c) => !cur.failed.includes(c)) ?? null;

  const onError = () => {
    if (!id || !url) return;
    const failed = [...cur.failed, url];
    const left = candidates.some((c) => !failed.includes(c));
    if (left || cur.resolved !== undefined || cur.looking) {
      setState({ ...cur, failed });
      return;
    }
    setState({ ...cur, failed, looking: true });
    void resolveSteamHeader(id).then((found) => {
      setState((s) => (s.appid !== id ? s : { ...s, resolved: found, looking: false }));
    });
  };

  return { url, onError };
}
