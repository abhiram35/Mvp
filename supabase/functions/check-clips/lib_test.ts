// Deno tests for check-clips/lib.ts.  Run: cd supabase/functions && deno test check-clips/
// (no remote imports; fetch is faked)

import {
  buildCheckRequest,
  checkAll,
  checkClip,
  classifyStatus,
  type ClipRow,
  type FetchLike,
  summarize,
  toClipRows,
} from './lib.ts';

function eq(actual: unknown, expected: unknown, msg = '') {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) throw new Error(`${msg} expected ${e}, got ${a}`);
}

const yt: ClipRow = { id: 'c1', url: 'https://youtu.be/dQw4w9WgXcQ', platform: 'youtube', video_id: 'dQw4w9WgXcQ' };
const tw: ClipRow = { id: 'c2', url: 'https://clips.twitch.tv/FunnySlug-abc', platform: 'twitch', video_id: 'FunnySlug-abc' };
const vod: ClipRow = { id: 'c3', url: 'https://www.twitch.tv/videos/123456', platform: 'twitch', video_id: '123456' };
const medal: ClipRow = { id: 'c4', url: 'https://medal.tv/games/valorant/clips/AbC123xyz', platform: 'medal', video_id: 'AbC123xyz' };

const status = (n: number): FetchLike => () => Promise.resolve({ status: n });

Deno.test('buildCheckRequest: YouTube uses the oEmbed endpoint with the canonical watch URL', () => {
  const r = buildCheckRequest(yt)!;
  eq(r.method, 'GET');
  eq(r.url, 'https://www.youtube.com/oembed?url=https%3A%2F%2Fwww.youtube.com%2Fwatch%3Fv%3DdQw4w9WgXcQ&format=json');
});

Deno.test('buildCheckRequest: Twitch clip, Twitch VOD and Medal use HEAD on the expected host', () => {
  eq(buildCheckRequest(tw), { url: 'https://clips.twitch.tv/FunnySlug-abc', method: 'HEAD' });
  eq(buildCheckRequest(vod), { url: 'https://www.twitch.tv/videos/123456', method: 'HEAD' });
  eq(buildCheckRequest(medal), { url: 'https://medal.tv/games/valorant/clips/AbC123xyz', method: 'HEAD' });
});

Deno.test('buildCheckRequest: refuses rows it cannot trust (no fetch of arbitrary URLs)', () => {
  eq(buildCheckRequest({ ...yt, video_id: 'short' }), null);
  eq(buildCheckRequest({ ...yt, video_id: 'dQw4w9WgXc/../' }), null);
  eq(buildCheckRequest({ ...tw, video_id: 'a b' }), null);
  eq(buildCheckRequest({ ...medal, url: 'http://medal.tv/clips/abc' }), null);
  eq(buildCheckRequest({ ...medal, url: 'https://evil.example/clips/abc' }), null);
  eq(buildCheckRequest({ ...medal, url: 'https://medal.tv.evil.example/clips/abc' }), null);
  eq(buildCheckRequest({ ...medal, url: 'not a url' }), null);
  eq(buildCheckRequest({ ...yt, platform: 'vimeo' as never }), null);
});

Deno.test('classifyStatus: YouTube', () => {
  eq(classifyStatus('youtube', 200), 'available');
  for (const s of [401, 403, 404]) eq(classifyStatus('youtube', s), 'unavailable', String(s));
  for (const s of [301, 400, 429, 500, 502, 503]) eq(classifyStatus('youtube', s), 'unknown', String(s));
});

Deno.test('classifyStatus: Twitch and Medal (404 = gone, 5xx = leave as is)', () => {
  for (const p of ['twitch', 'medal'] as const) {
    eq(classifyStatus(p, 200), 'available');
    eq(classifyStatus(p, 302), 'available');
    eq(classifyStatus(p, 404), 'unavailable');
    eq(classifyStatus(p, 410), 'unavailable');
    for (const s of [401, 403, 429, 500, 503]) eq(classifyStatus(p, s), 'unknown', `${p} ${s}`);
  }
});

Deno.test('checkClip maps responses to verdicts', async () => {
  eq(await checkClip(yt, status(200)), 'available');
  eq(await checkClip(yt, status(404)), 'unavailable');
  eq(await checkClip(yt, status(403)), 'unavailable');
  eq(await checkClip(tw, status(404)), 'unavailable');
  eq(await checkClip(medal, status(404)), 'unavailable');
  eq(await checkClip(medal, status(503)), 'unknown');
});

Deno.test('checkClip: network errors and malformed rows are unknown, never thrown', async () => {
  eq(await checkClip(yt, () => Promise.reject(new TypeError('connection reset'))), 'unknown');
  eq(await checkClip({ ...yt, video_id: 'x' }, status(200)), 'unknown');
});

Deno.test('checkClip: times out (aborts the request) and answers unknown', async () => {
  let aborted = false;
  const hang: FetchLike = (_url, init) =>
    new Promise((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => {
        aborted = true;
        reject(new DOMException('aborted', 'AbortError'));
      });
    });
  eq(await checkClip(yt, hang, 20), 'unknown');
  eq(aborted, true, 'request was aborted');
});

Deno.test('checkClip: sends an 8 s default timeout signal, HEAD for Twitch / Medal, GET for YouTube', async () => {
  const seen: Array<{ url: string; method?: string; hasSignal: boolean }> = [];
  const spy: FetchLike = (url, init) => {
    seen.push({ url, method: init?.method, hasSignal: !!init?.signal });
    return Promise.resolve({ status: 200 });
  };
  await checkClip(yt, spy);
  await checkClip(tw, spy);
  await checkClip(medal, spy);
  eq(seen.map((s) => s.method), ['GET', 'HEAD', 'HEAD']);
  eq(seen.every((s) => s.hasSignal), true);
});

Deno.test('checkClip: HEAD refused with 405 is retried once with GET', async () => {
  const methods: string[] = [];
  const f: FetchLike = (_u, init) => {
    methods.push(init?.method ?? '');
    return Promise.resolve({ status: init?.method === 'HEAD' ? 405 : 404 });
  };
  eq(await checkClip(medal, f), 'unavailable');
  eq(methods, ['HEAD', 'GET']);
});

Deno.test('checkAll: keeps order, respects the concurrency limit, isolates failures', async () => {
  const clips: ClipRow[] = Array.from({ length: 12 }, (_, i) => ({ ...medal, id: `m${i}`, url: `https://medal.tv/clips/id${i}abc` }));
  let running = 0;
  let peak = 0;
  const f: FetchLike = async (url) => {
    running++;
    peak = Math.max(peak, running);
    await new Promise((r) => setTimeout(r, 5));
    running--;
    if (url.includes('id3abc')) throw new Error('boom');
    return { status: url.includes('id5abc') ? 404 : 200 };
  };
  const out = await checkAll(clips, f, 4);
  eq(out.map((o) => o.id), clips.map((c) => c.id));
  eq(out[3]!.verdict, 'unknown');
  eq(out[5]!.verdict, 'unavailable');
  eq(out[0]!.verdict, 'available');
  eq(peak <= 4, true, `peak ${peak}`);
  eq(summarize(out), { checked: 12, available: 10, unavailable: 1, unknown: 1 });
});

Deno.test('checkAll: empty input', async () => {
  eq(await checkAll([], status(200)), []);
});

Deno.test('toClipRows drops malformed rows', () => {
  eq(toClipRows(null), []);
  eq(
    toClipRows([yt, { id: 1 }, null, { ...tw, platform: 'vimeo' }, { id: 'x', url: 'u', platform: 'medal', video_id: 'v' }]).map((c) => c.id),
    ['c1', 'x'],
  );
});
