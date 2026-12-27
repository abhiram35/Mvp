# Vinq News

Gaming news in the Community feed, posted automatically by the **Vinq News** account. There is no
separate news tab: stories are ordinary community posts of kind `news`, so players can GG, reply,
share, report or block them like any post, and each one shows up in its game's space.

## How it works

```
Supabase Cron (every hour at :17)
  → pg_net POST https://<project>.functions.supabase.co/news-bot
      → gg_news_run_gate(1200)        at most one run per 20 minutes
      → Steam announcements + feeds    supabase/functions/news-bot/lib.ts (STEAM_APPS, FEEDS)
      → pickStories                    new, < 3 days old, 1 per game (or general) per run, ≤ 4 per run
      → summary                        Claude (if ANTHROPIC_API_KEY is set) or a short excerpt of the feed text
      → gg_post_news(...)              dedupe + caps, inserts the post as Vinq News
```

- **Migration:** `supabase/migrations/0045_news.sql` (apply after 0026). Tests: `supabase/tests/news_test.sql`.
- **Edge Function:** `supabase/functions/news-bot` (`verify_jwt = false`; the run gate makes extra calls harmless).
- **App:** `src/features/community/News.tsx` (news mark, "Read on …" row, in-app browser), `FeedPost.tsx`,
  `src/app/community/[id].tsx`.

## Rules

| Rule | Where |
| --- | --- |
| Only the bot posts `news`; players' inserts or kind changes to `news` are refused | trigger `community_posts_a0_news_guard` |
| Links are https only (≤ 1000 chars); source name ≤ 60 chars | `community_posts` checks, app re-checks before opening |
| Never the same story twice (by feed id and by link) | `news_items` |
| At most 3 stories per game, 4 general and 12 in all per 24 hours | `gg_post_news` (3/game, 12 total) and `pickStories` (general) |
| Headline (≤ 120 chars), a summary (≤ 600) and the link. No full articles, no images | `gg_post_news`, `lib.ts` |
| The players' 10-posts-an-hour limit doesn't apply to the bot (it has its own caps) | `gg_post_news` |
| The account can't be signed in to: no password, a `.invalid` email | 0045 section 3 |

## Sources

- **Steam** official announcements (`ISteamNews/GetNewsForApp`, feed `steam_community_announcements`) for
  CS2, Dota 2, PUBG, Apex Legends, GTA V, Baldur's Gate 3, Elden Ring, Cyberpunk 2077, Black Myth and RDR2.
- **Outlook Respawn** gaming and esports feeds (India: BGMI, Free Fire, Indian esports, big gaming news).
  Stories that match no Vinq game may be posted as **General** news, at most 4 a day.
- **Inven Global** main feed (global esports): only stories about a Vinq game.
- Stories are tagged by keywords in the headline (`matchGame`). Sponsored posts, giveaways and
  redeem-code posts are always skipped. Only stories from the last 3 days are posted; a story older
  than a day starts with its date ("23 Dec · …"), since the post itself shows when it was posted.
- Feeds were checked live on 27 Dec 2026 (Inven Global's per-game feeds return 404, so they aren't used).
  The function's response lists, per source, how many stories it read, how many were about a Vinq
  game, how many were recent enough, and the newest one's age, so a dead feed is easy to spot.

To add a source, add it to `STEAM_APPS` or `FEEDS` in `lib.ts`, add a test, and redeploy the function.

## AI summaries (optional)

Without a key, the summary is the first ~280 characters of the feed's own text. To have Claude write a
neutral one- or two-sentence summary instead, add an Edge Function secret in the Supabase dashboard
(Edge Functions → Secrets):

- `ANTHROPIC_API_KEY` – your Anthropic API key (never put it in the app or in git).
- `NEWS_MODEL` – optional, default `claude-haiku-5-5`.

The story text is passed as data (`<story>` tags) with instructions to ignore anything inside it, and the
reply is length-checked; if the call fails, the excerpt is used.

## Operating it

- Turn it off: `select cron.unschedule('vinq-news-bot');`
- Turn it on again: re-run section 5 of 0045 (it reads the function address from the `send_push_url` Vault secret).
- See what was posted: `select * from news_items order by created_at desc limit 20;`
- Remove a story: delete the post as a moderator (the `news_items` row stays, so it isn't posted again).
