// Vinq Edge Function: news-bot
// Posts gaming news into the Community feed as "Vinq News" (kind 'news'). Called every hour by
// Supabase Cron (migration 0045). Contract: docs/NEWS.md.
//
//  1. gg_news_run_gate: at most one run per 20 minutes, so calling the open URL more often does nothing.
//  2. Reads official Steam announcements and a few esports news feeds (lib.ts: STEAM_APPS, FEEDS).
//  3. Picks up to 4 new stories from the last 3 days, one per game (lib.ts: pickStories); stories about
//     no Vinq game come only from general feeds, 4 a day at most. The database also caps news at 3 per
//     game and 12 in all per 24 hours and refuses duplicates.
//  4. Each post is the headline, a short summary and the link to the source. The summary is written
//     by Claude when the ANTHROPIC_API_KEY secret is set (model: NEWS_MODEL, default claude-haiku-5-5),
//     otherwise it's a short excerpt of the feed's own text. Full articles and images are never copied.
// Secrets: none required. Optional: ANTHROPIC_API_KEY, NEWS_MODEL.

// deno-lint-ignore no-import-prefix -- Supabase's documented style for Edge Functions
import { createClient } from 'npm:@supabase/supabase-js@2.119.0';
import {
  describe,
  excerpt,
  FEEDS,
  parseFeed,
  parseSteam,
  pickStories,
  readSummary,
  type RecentNews,
  steamUrl,
  STEAM_APPS,
  type Story,
  summaryRequest,
  withDateline,
} from './lib.ts';

const UA = 'VinqNewsBot/1.0 (+https://github.com/abhiram35/Mvp)';

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

async function getText(url: string, accept: string): Promise<string | null> {
  try {
    const res = await fetch(url, { headers: { 'User-Agent': UA, Accept: accept }, signal: AbortSignal.timeout(8000) });
    if (!res.ok) {
      console.error('news-bot: source', new URL(url).host, res.status);
      await res.body?.cancel();
      return null;
    }
    const text = await res.text();
    return text.length > 3_000_000 ? null : text;
  } catch (e) {
    console.error('news-bot: source', new URL(url).host, e instanceof Error ? e.name : 'error');
    return null;
  }
}

async function collect(): Promise<Story[]> {
  const steam = STEAM_APPS.map(async ({ appid, gameId }) => {
    const text = await getText(steamUrl(appid), 'application/json');
    if (!text) return [];
    try {
      return parseSteam(JSON.parse(text), appid, gameId);
    } catch {
      return [];
    }
  });
  const feeds = FEEDS.map(async (f) => {
    const xml = await getText(f.url, 'application/rss+xml, application/atom+xml, application/xml, text/xml');
    return xml ? parseFeed(xml, f.source, f.gameId, f.general) : [];
  });
  return (await Promise.all([...steam, ...feeds])).flat();
}

async function summarise(story: Story, key: string, model: string): Promise<string | null> {
  try {
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      body: JSON.stringify(summaryRequest(story, model)),
      signal: AbortSignal.timeout(20000),
    });
    if (!res.ok) {
      console.error('news-bot: summary failed', res.status);
      await res.body?.cancel();
      return null;
    }
    return readSummary(await res.json());
  } catch {
    return null;
  }
}

Deno.serve(async (req: Request) => {
  if (req.method !== 'POST') return json(405, { error: 'method_not_allowed' });
  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!supabaseUrl || !serviceKey) return json(500, { error: 'not_configured' });
  const admin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

  const { data: go, error: gateErr } = await admin.rpc('gg_news_run_gate', { p_min_gap_seconds: 1200 });
  if (gateErr) {
    console.error('news-bot: gate', gateErr.message);
    return json(500, { error: 'not_ready' });
  }
  if (go !== true) return json(200, { skipped: 'too_soon' });

  const result = { fetched: 0, picked: 0, posted: 0, ai: false, failed: 0, sources: {} as ReturnType<typeof describe> };
  try {
    const stories = await collect();
    result.fetched = stories.length;
    result.sources = describe(stories, Date.now());
    const since = new Date(Date.now() - 7 * 24 * 3600_000).toISOString();
    const { data: recent, error: recentErr } = await admin
      .from('news_items')
      .select('external_id, link_url, game_id, created_at')
      .gte('created_at', since)
      .limit(1000);
    if (recentErr) throw new Error(`recent: ${recentErr.message}`);

    const picked = pickStories(stories, (recent ?? []) as RecentNews[], Date.now());
    result.picked = picked.length;
    const key = Deno.env.get('ANTHROPIC_API_KEY');
    const model = Deno.env.get('NEWS_MODEL') || 'claude-haiku-5-5';
    result.ai = Boolean(key);

    for (const s of picked) {
      const summary = withDateline((key ? await summarise(s, key, model) : null) ?? excerpt(s.text), s.publishedAt, Date.now());
      const { data: postId, error } = await admin.rpc('gg_post_news', {
        p_external_id: s.externalId,
        p_game_id: s.gameId,
        p_title: s.title,
        p_body: summary,
        p_link_url: s.link,
        p_source_name: s.source,
      });
      if (error) {
        result.failed++;
        console.error('news-bot: post', error.message);
      } else if (postId) {
        result.posted++;
      }
    }
    return json(200, result);
  } catch (e) {
    console.error('news-bot:', e instanceof Error ? e.message : 'unknown');
    return json(500, { error: 'internal', ...result });
  }
});
