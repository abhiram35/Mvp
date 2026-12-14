// Pure helpers for the check-clips Edge Function (no Supabase, no Deno APIs except fetch/AbortController,
// which are injected, so everything here is unit-testable).

export const BATCH_SIZE = 50;
export const REQUEST_TIMEOUT_MS = 8_000;

export type Platform = 'youtube' | 'twitch' | 'medal';
/** available = the clip is still there; unavailable = gone / private; unknown = could not tell (leave as is). */
export type Verdict = 'available' | 'unavailable' | 'unknown';

export interface ClipRow {
  id: string;
  url: string;
  platform: Platform;
  video_id: string;
}

export interface CheckRequest {
  url: string;
  method: 'GET' | 'HEAD';
}

const YOUTUBE_ID_RE = /^[A-Za-z0-9_-]{11}$/;
const TWITCH_SLUG_RE = /^[A-Za-z0-9_-]{3,100}$/;
const TWITCH_VOD_RE = /^[0-9]{1,15}$/;
const MEDAL_HOSTS = new Set(['medal.tv', 'www.medal.tv']);

export function isPlatform(value: unknown): value is Platform {
  return value === 'youtube' || value === 'twitch' || value === 'medal';
}

/**
 * The request that tells us whether a clip is still up, or null when the row looks wrong
 * (never fetch a URL we did not build or validate ourselves).
 *   YouTube: oEmbed for the canonical watch URL (GET: the status is the answer).
 *   Twitch:  HEAD clips.twitch.tv/<slug> (or twitch.tv/videos/<id> for a VOD).
 *   Medal:   HEAD the stored clip URL (https, medal.tv only).
 */
export function buildCheckRequest(clip: ClipRow): CheckRequest | null {
  switch (clip.platform) {
    case 'youtube': {
      if (!YOUTUBE_ID_RE.test(clip.video_id)) return null;
      const watch = `https://www.youtube.com/watch?v=${clip.video_id}`;
      return { url: `https://www.youtube.com/oembed?url=${encodeURIComponent(watch)}&format=json`, method: 'GET' };
    }
    case 'twitch': {
      if (TWITCH_VOD_RE.test(clip.video_id)) {
        return { url: `https://www.twitch.tv/videos/${clip.video_id}`, method: 'HEAD' };
      }
      if (!TWITCH_SLUG_RE.test(clip.video_id)) return null;
      return { url: `https://clips.twitch.tv/${clip.video_id}`, method: 'HEAD' };
    }
    case 'medal': {
      let u: URL;
      try {
        u = new URL(clip.url);
      } catch {
        return null;
      }
      if (u.protocol !== 'https:' || !MEDAL_HOSTS.has(u.hostname.toLowerCase())) return null;
      return { url: u.toString(), method: 'HEAD' };
    }
    default:
      return null;
  }
}

/**
 * HTTP status → verdict.
 *   YouTube oEmbed: 200 = there, 401 / 403 / 404 = private or gone.
 *   Twitch / Medal: 2xx (3xx after redirects) = there, 404 / 410 = gone.
 *   Everything else (429, 5xx, 405 …) says nothing about the clip → unknown.
 */
export function classifyStatus(platform: Platform, status: number): Verdict {
  if (platform === 'youtube') {
    if (status === 200) return 'available';
    if (status === 401 || status === 403 || status === 404) return 'unavailable';
    return 'unknown';
  }
  if (status >= 200 && status < 400) return 'available';
  if (status === 404 || status === 410) return 'unavailable';
  return 'unknown';
}

export type FetchLike = (input: string, init?: RequestInit) => Promise<{ status: number }>;

/** Check one clip. Never throws: timeouts and network errors are 'unknown' (leave the clip as it is). */
export async function checkClip(
  clip: ClipRow,
  doFetch: FetchLike,
  timeoutMs: number = REQUEST_TIMEOUT_MS,
): Promise<Verdict> {
  const req = buildCheckRequest(clip);
  if (!req) return 'unknown';
  const attempt = async (method: 'GET' | 'HEAD'): Promise<number | null> => {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await doFetch(req.url, {
        method,
        redirect: 'follow',
        signal: ctrl.signal,
        headers: { 'User-Agent': 'VinqClipChecker/1.0', Accept: '*/*' },
      });
      return res.status;
    } catch {
      return null; // network error or timeout
    } finally {
      clearTimeout(timer);
    }
  };
  let status = await attempt(req.method);
  // Some hosts refuse HEAD: ask again with GET before giving up.
  if (status === 405 || status === 501) {
    if (req.method === 'HEAD') status = await attempt('GET');
  }
  return status === null ? 'unknown' : classifyStatus(clip.platform, status);
}

export interface Outcome {
  id: string;
  verdict: Verdict;
}

/** Check clips with a small concurrency limit; the result keeps the input order. */
export async function checkAll(
  clips: readonly ClipRow[],
  doFetch: FetchLike,
  concurrency = 5,
  timeoutMs: number = REQUEST_TIMEOUT_MS,
): Promise<Outcome[]> {
  const out: Outcome[] = new Array(clips.length);
  let next = 0;
  const worker = async () => {
    while (next < clips.length) {
      const i = next++;
      const clip = clips[i]!;
      out[i] = { id: clip.id, verdict: await checkClip(clip, doFetch, timeoutMs) };
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, clips.length) }, worker));
  return out;
}

export function summarize(outcomes: readonly Outcome[]): { checked: number; available: number; unavailable: number; unknown: number } {
  const s = { checked: outcomes.length, available: 0, unavailable: 0, unknown: 0 };
  for (const o of outcomes) s[o.verdict]++;
  return s;
}

/** Rows from the database → typed clips; anything malformed is dropped. */
export function toClipRows(rows: unknown): ClipRow[] {
  if (!Array.isArray(rows)) return [];
  const out: ClipRow[] = [];
  for (const r of rows) {
    if (!r || typeof r !== 'object') continue;
    const { id, url, platform, video_id } = r as Record<string, unknown>;
    if (typeof id === 'string' && typeof url === 'string' && typeof video_id === 'string' && isPlatform(platform)) {
      out.push({ id, url, platform, video_id });
    }
  }
  return out;
}
