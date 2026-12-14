// Vinq Edge Function: check-clips
// Called on a schedule (GitHub Action / pg_cron + pg_net) with POST and the header
//   x-gg-cron-secret: <CHECK_CLIPS_SECRET>
// → takes the 50 clips that were checked longest ago (never checked first), asks YouTube / Twitch / Medal
//   whether each one is still up (8 s timeout per request) and records the answer with the service-role
//   RPC mark_clip_availability(). Unavailable clips disappear from the feeds; they come back by themselves
//   if the clip is reachable again. Network errors, timeouts and 5xx leave a clip's state as it is (it is
//   still marked as checked, so it goes to the back of the queue).
//
// Deploy with:  supabase functions deploy check-clips --no-verify-jwt
// (the caller has no user JWT; the shared secret protects the function instead).
//
// Responses (JSON): 200 { checked, available, unavailable, unknown } | 401 unauthorized
//                   405 method_not_allowed | 500 not_configured / internal
//
// Secrets: CHECK_CLIPS_SECRET (required). SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are injected by Supabase.

// deno-lint-ignore no-import-prefix -- Supabase's documented style for Edge Functions
import { createClient } from 'npm:@supabase/supabase-js@2.119.0';
import { json } from '../_shared/cors.ts';
import { safeEqual } from '../_shared/push.ts';
import { BATCH_SIZE, checkAll, summarize, toClipRows } from './lib.ts';

Deno.serve(async (req: Request) => {
  if (req.method !== 'POST') return json(405, { error: 'method_not_allowed' });

  const secret = Deno.env.get('CHECK_CLIPS_SECRET');
  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!secret || !supabaseUrl || !serviceKey) {
    console.error('check-clips: missing CHECK_CLIPS_SECRET or Supabase env');
    return json(500, { error: 'not_configured' });
  }
  if (!safeEqual(req.headers.get('x-gg-cron-secret') ?? '', secret)) {
    return json(401, { error: 'unauthorized' });
  }

  const admin = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  try {
    const { data, error } = await admin
      .from('clips')
      .select('id, url, platform, video_id, available')
      .is('removed_at', null)
      .order('checked_at', { ascending: true, nullsFirst: true })
      .order('created_at', { ascending: true })
      .limit(BATCH_SIZE);
    if (error) throw new Error(`load clips: ${error.message}`);

    const wasAvailable = new Map<string, boolean>(
      (Array.isArray(data) ? data : []).map((r: { id: string; available: boolean | null }) => [r.id, r.available !== false]),
    );
    const outcomes = await checkAll(toClipRows(data), (url, init) => fetch(url, init));

    // Record every answer. 'unknown' keeps the clip's current state but still moves it to the back of the
    // queue (checked_at), so a run of unreachable clips cannot starve the rest.
    let failed = 0;
    for (const o of outcomes) {
      const { error: rpcErr } = await admin.rpc('mark_clip_availability', {
        p_clip_id: o.id,
        p_available: o.verdict === 'unknown' ? (wasAvailable.get(o.id) ?? true) : o.verdict === 'available',
      });
      if (rpcErr) {
        failed++;
        console.error(`check-clips: mark_clip_availability failed for ${o.id}: ${rpcErr.message}`);
      }
    }
    if (failed > 0) return json(500, { error: 'internal', failed, ...summarize(outcomes) });
    return json(200, summarize(outcomes));
  } catch (err) {
    console.error('check-clips:', err instanceof Error ? err.message : String(err));
    return json(500, { error: 'internal' });
  }
});
