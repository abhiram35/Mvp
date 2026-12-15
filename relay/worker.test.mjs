// Run: node --test relay/worker.test.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';
import worker, { isAllowedPath, parseUpstream, rewriteLocation, upstreamRequest } from './worker.js';

const UP = 'https://swjjkryldavijgohiphy.supabase.co';
const env = { SUPABASE_URL: UP };

test('only Supabase API paths are forwarded', () => {
  for (const p of ['/rest/v1/profiles', '/auth/v1/token', '/storage/v1/object/public/avatars/a.png', '/realtime/v1/websocket', '/functions/v1/steam-link', '/graphql/v1']) {
    assert.equal(isAllowedPath(p), true, p);
  }
  for (const p of ['/', '/admin', '/rest/v2/x', '/rest/v1/../pg', '/restx/v1/', '/platform/v1/projects']) {
    assert.equal(isAllowedPath(p), false, p);
  }
});

test('upstream must be a real Supabase project URL (no open proxy)', () => {
  assert.equal(parseUpstream(UP), UP);
  assert.equal(parseUpstream(UP + '/'), UP);
  for (const bad of [undefined, '', 'http://swjjkryldavijgohiphy.supabase.co', 'https://evil.example', 'https://swjjkryldavijgohiphy.supabase.co.evil.example', 'https://x.supabase.co']) {
    assert.equal(parseUpstream(bad), null, String(bad));
  }
});

test('requests keep method, path, query, body and auth headers; Cloudflare headers are dropped', async () => {
  const req = new Request('https://relay.example.workers.dev/rest/v1/clips?select=id&limit=5', {
    method: 'POST',
    headers: { apikey: 'anon', authorization: 'Bearer t', 'content-type': 'application/json', 'cf-connecting-ip': '1.2.3.4', 'cf-ray': 'r' },
    body: '{"a":1}',
  });
  const out = upstreamRequest(req, UP);
  assert.equal(out.url, UP + '/rest/v1/clips?select=id&limit=5');
  assert.equal(out.method, 'POST');
  assert.equal(out.headers.get('apikey'), 'anon');
  assert.equal(out.headers.get('authorization'), 'Bearer t');
  assert.equal(out.headers.get('cf-ray'), null);
  assert.equal(out.headers.get('cf-connecting-ip'), null);
  assert.equal(out.headers.get('x-forwarded-for'), '1.2.3.4');
  assert.equal(await out.text(), '{"a":1}');
});

test('redirects to Supabase are rewritten to the relay; others untouched', () => {
  assert.equal(rewriteLocation(UP + '/auth/v1/verify?token=x', UP, 'https://r.dev'), 'https://r.dev/auth/v1/verify?token=x');
  assert.equal(rewriteLocation('vinq://auth/callback?code=1', UP, 'https://r.dev'), 'vinq://auth/callback?code=1');
  assert.equal(rewriteLocation(null, UP, 'https://r.dev'), null);
});

test('handler: health, 404 and misconfiguration', async () => {
  assert.equal((await worker.fetch(new Request('https://r.dev/health'), env)).status, 200);
  assert.equal((await worker.fetch(new Request('https://r.dev/secret'), env)).status, 404);
  assert.equal((await worker.fetch(new Request('https://r.dev/rest/v1/x'), {})).status, 500);
});

test('handler forwards to Supabase and rewrites Location', async () => {
  const realFetch = globalThis.fetch;
  let seen;
  globalThis.fetch = async (r) => {
    seen = r;
    return new Response(null, { status: 303, headers: { location: UP + '/auth/v1/callback?x=1' } });
  };
  try {
    const res = await worker.fetch(new Request('https://r.dev/auth/v1/verify?type=signup'), env);
    assert.equal(seen.url, UP + '/auth/v1/verify?type=signup');
    assert.equal(res.status, 303);
    assert.equal(res.headers.get('location'), 'https://r.dev/auth/v1/callback?x=1');
  } finally {
    globalThis.fetch = realFetch;
  }
});
