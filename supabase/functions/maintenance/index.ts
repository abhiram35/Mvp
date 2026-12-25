// Vinq Edge Function: maintenance
// Called on a schedule with POST and the header x-gg-cron-secret: <MAINTENANCE_SECRET>.
//  1. Deletes storage files queued in pending_storage_deletions (e.g. the avatar of an account a
//     parent deleted). SQL can't delete Storage objects, so this uses the Storage API.
//  2. If PURGE_INCOMPLETE_SIGNUPS=true: purge_incomplete_signups(PURGE_AFTER_DAYS) removes sign-ups
//     that never finished the age step (under-13s who closed the app, abandoned accounts).
//     Leave it off until the app build with the age step is the one people use.
// Secrets: MAINTENANCE_SECRET (required), PURGE_INCOMPLETE_SIGNUPS, PURGE_AFTER_DAYS (optional).

// deno-lint-ignore no-import-prefix -- Supabase's documented style for Edge Functions
import { createClient } from 'npm:@supabase/supabase-js@2.119.0';
import { json } from '../_shared/cors.ts';
import { safeEqual } from '../_shared/push.ts';
import { DRAIN_BATCH, groupByBucket, type PendingDeletion, purgeDays, purgeEnabled } from './lib.ts';

Deno.serve(async (req: Request) => {
  if (req.method !== 'POST') return json(405, { error: 'method_not_allowed' });

  const secret = Deno.env.get('MAINTENANCE_SECRET');
  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!secret || !supabaseUrl || !serviceKey) {
    console.error('maintenance: missing MAINTENANCE_SECRET or Supabase env');
    return json(500, { error: 'not_configured' });
  }
  if (!safeEqual(req.headers.get('x-gg-cron-secret') ?? '', secret)) {
    return json(401, { error: 'unauthorized' });
  }

  const admin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const result = { files_deleted: 0, files_skipped: 0, signups_purged: null as number | null };

  try {
    const { data, error } = await admin
      .from('pending_storage_deletions')
      .select('id, bucket_id, path')
      .is('processed_at', null)
      .order('created_at', { ascending: true })
      .limit(DRAIN_BATCH);
    if (error) throw new Error(`load queue: ${error.message}`);
    const rows = (data ?? []) as PendingDeletion[];
    const groups = groupByBucket(rows);
    const done: string[] = [];
    for (const [bucket, list] of groups) {
      const { error: rmErr } = await admin.storage.from(bucket).remove(list.map((r) => r.path));
      if (rmErr) {
        console.error('maintenance: storage remove failed', bucket, rmErr.message);
        continue;
      }
      done.push(...list.map((r) => r.id));
      result.files_deleted += list.length;
    }
    // Unsafe rows are never acted on; mark them so they don't block the queue, and log for review.
    const skipped = rows.filter((r) => ![...groups.values()].some((l) => l.some((x) => x.id === r.id)));
    result.files_skipped = skipped.length;
    if (skipped.length) console.error('maintenance: skipped unsafe queue rows', skipped.length);
    const finished = [...done, ...skipped.map((r) => r.id)];
    if (finished.length) {
      const { error: upErr } = await admin
        .from('pending_storage_deletions')
        .update({ processed_at: new Date().toISOString() })
        .in('id', finished);
      if (upErr) console.error('maintenance: mark processed failed', upErr.message);
    }

    if (purgeEnabled(Deno.env.get('PURGE_INCOMPLETE_SIGNUPS'))) {
      const { data: n, error: pErr } = await admin.rpc('purge_incomplete_signups', {
        p_days: purgeDays(Deno.env.get('PURGE_AFTER_DAYS')),
      });
      if (pErr) throw new Error(`purge: ${pErr.message}`);
      result.signups_purged = typeof n === 'number' ? n : null;
    }
    return json(200, result);
  } catch (e) {
    console.error('maintenance:', e instanceof Error ? e.message : 'unknown');
    return json(500, { error: 'internal', ...result });
  }
});
