// Vinq relay: a Cloudflare Worker that forwards the app's Supabase traffic.
//
// Why: several Indian ISPs (Jio, Airtel, ACT) block DNS for *.supabase.co, so the app can't find its
// backend ("Unable to resolve host"). Cloudflare isn't blocked, so the app talks to this Worker and the
// Worker talks to Supabase. Nothing is stored or logged here; requests pass through unchanged.
//
// Deploy: see relay/README.md. Set SUPABASE_URL (a plain variable, not a secret: it's public).

/** Only Supabase's public API paths are forwarded; everything else gets 404. */
export const ALLOWED_PREFIXES = [
  '/rest/v1/',
  '/auth/v1/',
  '/storage/v1/',
  '/realtime/v1/',
  '/functions/v1/',
  '/graphql/v1',
];

/** Hop-by-hop and Cloudflare-added headers that must not be forwarded upstream. */
const DROP_REQUEST_HEADERS = ['host', 'cf-connecting-ip', 'cf-ipcountry', 'cf-ray', 'cf-visitor', 'x-real-ip'];

export function isAllowedPath(pathname) {
  if (typeof pathname !== 'string' || pathname.includes('..') || pathname.includes('\\')) return false;
  return ALLOWED_PREFIXES.some((p) => pathname === p.replace(/\/$/, '') || pathname.startsWith(p));
}

/** https://<ref>.supabase.co only, so a misconfiguration can't turn this into an open proxy. */
export function parseUpstream(value) {
  try {
    const u = new URL(value);
    if (u.protocol !== 'https:' || !/^[a-z0-9]{20}\.supabase\.co$/.test(u.hostname)) return null;
    return u.origin;
  } catch {
    return null;
  }
}

/** Builds the request sent to Supabase: same method, body and headers, upstream host. */
export function upstreamRequest(request, upstream) {
  const incoming = new URL(request.url);
  const target = new URL(incoming.pathname + incoming.search, upstream);
  const headers = new Headers(request.headers);
  for (const h of DROP_REQUEST_HEADERS) headers.delete(h);
  const clientIp = request.headers.get('cf-connecting-ip');
  if (clientIp) headers.set('x-forwarded-for', clientIp);
  // Copying the incoming Request carries method and streamed body (the standard Workers pattern);
  // the second step swaps in the cleaned headers and keeps redirects for the client to follow.
  const copy = new Request(target.toString(), request);
  return new Request(copy, { headers, redirect: 'manual' });
}

/**
 * Rewrites Supabase's own host in redirect Location headers back to the relay, so the browser never
 * gets sent to the blocked *.supabase.co (e.g. auth email links, storage redirects).
 */
export function rewriteLocation(location, upstream, relayOrigin) {
  if (!location) return location;
  return location.startsWith(upstream) ? relayOrigin + location.slice(upstream.length) : location;
}

export default {
  async fetch(request, env) {
    const upstream = parseUpstream(env.SUPABASE_URL);
    if (!upstream) return new Response('Relay not configured', { status: 500 });

    const url = new URL(request.url);
    if (url.pathname === '/' || url.pathname === '/health') {
      return new Response('ok', { headers: { 'content-type': 'text/plain', 'cache-control': 'no-store' } });
    }
    if (!isAllowedPath(url.pathname)) return new Response('Not found', { status: 404 });

    // Realtime uses WebSockets: Cloudflare passes the upgrade straight through when we fetch it.
    const response = await fetch(upstreamRequest(request, upstream));
    if (response.status === 101) return response;

    const location = response.headers.get('location');
    if (!location) return response;
    const headers = new Headers(response.headers);
    headers.set('location', rewriteLocation(location, upstream, url.origin));
    return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
  },
};
