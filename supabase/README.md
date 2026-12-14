# Vinq backend (Supabase)

Everything the app needs lives in `migrations/`. Run the files **in order**:

| File | What it does |
| --- | --- |
| `0001_schema.sql` | Tables, constraints, indexes |
| `0002_security.sql` | Row Level Security (who can read/write what), block rules |
| `0003_functions.sql` | Server functions the app calls (`get_or_create_dm`, `accept_lfg_request`, `find_squadmates`, …) |
| `0004_realtime_storage.sql` | Live updates for chat/requests/friends + the `avatars` image bucket |
| `0005_seed_games.sql` | The list of games (BGMI, Free Fire MAX, Valorant, …) |
| `0006_community.sql` | Community (blog / forum): takes, questions, replies, GGs, solutions, plus their server functions |
| `0007_custom_themes.sql` | Custom AI themes: saved themes, generation log, monthly quota (`get_theme_quota`) |
| `0008_engagement.sql` | Notifications (inbox + push), teammate ratings, XP / levels, reputation in squad finder |
| `0009_safety_telemetry.sql` | Moderators + bans, profanity filter, report queue, product events, crash reports, beta metrics |
| `0010_games_steam.sql` | Game categories (Competitive / Story / Co-op & Casual), story games, game artwork, private in-game IDs, "playing now", spoiler tags, Steam accounts |
| `0011_review_fixes.sql` | Privacy and safety fixes for 0010: in-game IDs and Steam accounts only visible to friends / squad chats / DMs where the player wrote to you, safer Steam linking (2 steps), one-call profile game saving, Steam name filter, Genshin Impact moved to Co-op & Casual |
| `0012_rename_vinq.sql` | The app is now called Vinq: updates the default squad-chat notification title and two moderation messages |
| `0013_feedback.sql` | In-app **Send feedback** (ideas, bugs, other). Players can only send; you read it in Table Editor → `feedback`. 10 per player per day |
| `0014_scrims.sql` | **Scrims** (VALORANT and CS2): teams, invites, scrim board, requests, group chat for both rosters, check-in, results, disputes, no-shows, team stats. See `docs/SCRIMS.md` |
| `0015_scrim_streams.sql` | **Streaming scrims**: opt-in "OK to stream", YouTube/Twitch link per scrim, moderator-featured scrims |
| `0016_tournaments.sql` | **Tournaments**: verified organisers (apply → moderator review), free single-elimination cups with registration, check-in, auto bracket with byes, match chats, results/disputes, streamed on YouTube/Twitch. See `docs/TOURNAMENTS.md` |
| `0017_clips_party.sql` | **Clips + Party**: share YouTube/Twitch/Medal clip links (GGs, comments, Squad / For you / Cups feeds) and the Lobby's party (up to 5 players, invites expire after 1 hour, ready checks). See `docs/CLIPS_AND_PARTY.md` |
| `0018_now_playing.sql` | **Currently playing**: marking a game "Playing now" clears it on your other games, so the live status badge shows one game. (If you already ran this as `0014_now_playing.sql`, running it again is harmless.) |
| `0019_hardening.sql` | **Hardening**: rate limits on every write path (`rate_limited`), a database toxicity filter that rejects severe slurs (`blocked_content`, moderator-editable term list), clip availability (`check-clips`), missing indexes, a security sweep (see `docs/SECURITY.md`), party voice link, wider product-event names, and a public `ping()` for the keep-alive |
| `0020_round2.sql` | **Round 2**: cursor pagination (`get_clip_feed_page`, `list_community_posts_page`), profile privacy (column-level SELECT on `profiles` + `get_my_profile()`), notification preferences (`notification_prefs`, quiet hours, muted types, push only), moderator tools for content flags (`list_content_flags`, `resolve_content_flag`). See `docs/SECURITY.md` |

All files are safe to run again. Re-running them will not create duplicates, and it will not undo your own edits
to the game list.

> **Important: run new migrations BEFORE you publish a new app build or an over-the-air update.**
> A new version of the app expects the new database functions (for example `save_profile_games`). If the app
> goes out first, players get errors until the SQL is run. So the order is always: 1) run the new SQL files,
> 2) deploy changed Edge Functions, 3) publish the build or update.

## 1. Create a free Supabase project
1. Go to <https://supabase.com>, sign up, then click **New project**.
2. Pick a name (e.g. `gg`), set a strong database password (save it somewhere), and choose the region closest to your players. For India that's **Mumbai (ap-south-1)**.
3. Wait about 2 minutes while the project is created.

## 2. Run the migrations
**Option A: SQL Editor (easiest)**
1. In the dashboard open **SQL Editor → New query**.
2. Open `migrations/0001_schema.sql`, copy the whole file, paste it, and click **Run**.
3. Do the same for `0002`, `0003`, `0004`, `0005`, `0006`, `0007`, `0008`, `0009`, `0010`, `0011`, `0012`, `0013`, `0014`, `0015`, `0016`, `0017`, `0018`, `0019` and `0020`, in that order
   (so the full run order is **0001 → 0020**). Already ran some of them earlier? Just run the newer ones, in order.

**Option B: Supabase CLI**
```bash
npm i -g supabase            # or: brew install supabase/tap/supabase
supabase login
supabase link --project-ref <your-project-ref>   # the ref is in your project URL
supabase db push              # runs everything in supabase/migrations
```

To check it worked, open **Table Editor**. You should see tables like `profiles`, `lfg_posts` and `messages`, and `games` should have 27 rows.

## 3. Turn on email sign-in
1. **Authentication → Sign In / Providers → Email**: make sure it is **enabled**. Keep **Confirm email** on for real users. You can turn it off while testing.
2. **Authentication → URL Configuration**:
   - **Site URL**: your app's URL. During development `exp://localhost:8081` is fine.
   - **Redirect URLs**: add exactly `vinq://auth/callback` (production). Never add wildcards like `vinq://**` or `exp://**` to the production project: with Discord/Google sign-in, a wildcard lets an attacker send a victim's sign-in code to their own Expo Go app and take over the account. Use `exp://…` redirects only on a separate development project. Email confirmation and password reset use 6-digit codes (`{{ .Token }}`), so they need no redirect URL.

## 4. Connect the app
1. **Project Settings → API** (or **Data API / API Keys**): copy the **Project URL** and the **anon / publishable** key.
2. In the project root, create `.env`:
   ```
   EXPO_PUBLIC_SUPABASE_URL=https://xxxx.supabase.co
   EXPO_PUBLIC_SUPABASE_ANON_KEY=eyJ...
   ```
3. Restart `npx expo start`.

> Never put the **service_role** key in the app or in `.env` for the app. It bypasses all security.

## 5. Moderation: seeing and acting on reports
> Since `0009` there is an in-app **Moderation** screen (see [Moderation](#8-moderation) below). The dashboard steps
> here still work as a fallback.

Users can create reports, but they can never read them. Only you can, from the dashboard (the dashboard bypasses RLS).

1. **Table Editor → reports**. Sort by `created_at` and filter `status = open`.
2. `target_type` + `target_id` tell you what was reported:
   - `profile` → look up `target_id` in **profiles** (`id`)
   - `message` → **messages** (`id`)
   - `lfg_post` → **lfg_posts** (`id`)
   - `community_post` → **community_posts** (`id`)
   - `community_reply` → **community_replies** (`id`)
3. Take action, for example:
   - Delete the bad message or post row.
   - Ban a user: **Authentication → Users →** find them **→ Ban user**. To remove them completely, choose **Delete user**, which also removes all their data.
4. Set the report's `status` to `reviewed` (no action needed) or `actioned` (you did something).

### Moderating the Community
Reports on Community content have `target_type` = `community_post` or `community_reply`.
1. **Table Editor → reports**, filter `target_type` to `community_post` or `community_reply`.
2. Find the row with that `id` in **community_posts** or **community_replies** and delete it.
   Deleting a post also deletes its replies and GGs. Deleting the reply that was marked as the answer clears the answer.
3. For repeat offenders, ban the user (see above).

Handy SQL (SQL Editor):
```sql
select r.*, p.username as reporter
from reports r join profiles p on p.id = r.reporter_id
where r.status = 'open' order by r.created_at desc;
```

## 6. Custom AI themes
Players can type a vibe ("cold Norse war, blood and gold") and an AI designs a theme for them. This runs in a
small server program called an **Edge Function** (`functions/generate-theme`). It holds your AI key, so the app
never sees it. You need to deploy it once.

1. Run `migrations/0007_custom_themes.sql` (see step 2) if you haven't yet.
2. Get an AI key: go to <https://console.anthropic.com>, sign up, add a little credit under **Billing**, then
   **API Keys → Create key**. Copy it (it starts with `sk-ant-`).
3. Install the Supabase CLI and connect it to your project (in a terminal, from the project folder):
   ```bash
   npm i -g supabase            # or: brew install supabase/tap/supabase
   supabase login               # opens the browser
   supabase link --project-ref <your-project-ref>   # the ref is in your project URL: https://<ref>.supabase.co
   ```
4. Save the key as a secret (it is stored on Supabase, not in the app):
   ```bash
   supabase secrets set ANTHROPIC_API_KEY=sk-ant-...
   # optional: pick another model (default claude-sonnet-5-5)
   supabase secrets set THEME_MODEL=claude-sonnet-5-5
   ```
5. Deploy the function:
   ```bash
   supabase functions deploy generate-theme
   ```
   Run this again whenever files in `supabase/functions` change.
6. Try it in the app: **Profile → Theme → Create with AI**.

**Cost.** Each generation is one AI call and costs a little API money (a few cents at most; check current prices on the console's pricing page). Failed attempts
cost too but don't use up the player's quota, so each player is also limited to 10 failed attempts per 24 hours.

**Limits.** Each player gets **2 themes per month** (the month resets at 00:00 India time on the 1st) and can keep
**6 saved themes**. Deleting a theme does not give a generation back. To change the numbers, edit the one function
`theme_limit` at the top of `migrations/0007_custom_themes.sql` (`'monthly' then 2`, `'saved' then 6`,
`'failed_per_day' then 10`) and run that file again. No function redeploy is needed.

**Seeing what happened.** In **Table Editor**:
- `theme_generations`: one row per attempt. `status` is `succeeded`, `failed` (AI error, timeout, unreadable
  colours) or `rejected` (bad prompt or brand names in the result). `error` is a short code like `upstream_429`,
  `timeout`, `contrast:text`, `denylisted:words.squadUp`, `prompt_denylist`.
- `custom_themes`: saved themes, with the player's prompt (private, only you and the player can see it) and the
  full `spec`.
- Function logs: **Edge Functions → generate-theme → Logs**.

If every attempt fails with `not_configured`, the `ANTHROPIC_API_KEY` secret is missing. `upstream_401` means the
key is wrong; `upstream_400` with a valid key usually means the `THEME_MODEL` name is wrong.

## 7. Push notifications
The inbox (bell icon) works as soon as `0008` is run. Phone push notifications need three more things: the
`send-push` Edge Function, a shared secret, and two Vault secrets that tell the database where the function is.

1. Install and link the Supabase CLI (see step 6.3) if you haven't yet.
2. Make a random secret (any long random string). In a terminal:
   ```bash
   openssl rand -hex 32
   ```
   Copy the output. Below it is called `<secret>`.
3. Save it for the function and deploy the function (run this from the project folder). The database calls the
   function without a user login, so the login (JWT) check must be off; the secret protects it instead.
   `supabase/config.toml` already turns the check off for `send-push`, and `--no-verify-jwt` does the same thing
   (keep it as a safety net in case the CLI doesn't pick up the file).
   ```bash
   supabase secrets set PUSH_SHARED_SECRET=<secret>
   supabase functions deploy send-push --no-verify-jwt
   ```
4. Tell the database where the function is. In **SQL Editor** run (replace `<ref>` with your project ref and
   `<secret>` with the same secret):
   ```sql
   select vault.create_secret('https://<ref>.functions.supabase.co/send-push', 'send_push_url');
   select vault.create_secret('<secret>', 'send_push_secret');
   ```
   To change one later: **Project Settings → Vault** (or `select vault.update_secret(id, 'new value')`).
   If the secrets are missing, nothing breaks: the inbox still fills, only phone pushes are skipped.
5. **Android** push also needs Firebase (FCM) credentials uploaded to Expo/EAS. Follow Expo's guide:
   <https://docs.expo.dev/push-notifications/push-notifications-setup/> (section "Android: FCM credentials").
   iOS push credentials are created for you by `eas build` (paid Apple developer account required).
6. Remote push does **not** work in Expo Go on Android. Test it with an EAS build (development or preview).

**Checking it works.** Send yourself a friend request from a second account. Then:
- **Table Editor → notifications** should have a row.
- **Edge Functions → send-push → Logs** shows each call (`{ sent, removed }`). `401` means the two secrets don't match.
- `select * from net._http_response order by created desc limit 5;` shows the database's HTTP calls.

Chat messages push at most once per conversation per minute; newer messages update the same inbox row.
Optional: if you turned on Expo's "Enhanced push security", also `supabase secrets set EXPO_ACCESS_TOKEN=...`.

## 8. Moderation
1. Make yourself a moderator (SQL Editor, use your own username):
   ```sql
   insert into moderators(profile_id) select id from profiles where username = 'yourname';
   ```
   Restart the app. **Me → Moderation** appears.
2. Reports show up under **Open**. For each one you can **Dismiss**, **Remove content** (deletes the message / lobby /
   post / reply; for a profile it clears the bio and photo) or **Ban** for 1, 7 or 30 days. The player gets a
   notification. Banned players can still read and browse, but cannot post, message, host, join, reply, add friends
   or rate.
3. Lift a ban early from the app, or in SQL: `update profiles set banned_until = null where username = 'name';`
4. If a player is flagged "toxic" by 3 different teammates within 30 days, a report is filed automatically
   ("Auto: flagged toxic by 3+ teammates in 30 days").
5. The profanity filter masks abuse automatically ("f***"). Add a word:
   `insert into gg_blocked_words (word) values ('newword');` (lowercase; leetspeak and plurals are handled).
   Only new or edited text is masked.

To remove a moderator: `delete from moderators where profile_id = (select id from profiles where username = 'name');`

## 9. Beta metrics
As a moderator, open the in-app metrics screen, or run in SQL Editor:
```sql
select get_beta_metrics(14);
```
You get total and new players, daily active players (India time), lobbies, join requests,
squads formed, messages, community posts, ratings, day-1 / day-7 retention and errors in the last 24 hours. Raw data:
**Table Editor → app_events** and **app_errors** (crash reports with stack traces).

## 10. Email codes (sign-up and password reset without links)
The app asks for the 6-digit code from the email, so the emails must contain it.
1. **Authentication → Emails → Templates** (older dashboards: **Email Templates**).
2. **Confirm signup**: add a line such as `Your Vinq code is {{ .Token }}`.
3. **Reset password** (sometimes "Reset Password" / "Recovery"): add `Your Vinq reset code is {{ .Token }}`.
4. Save both. You can keep the links in the emails too; the app only needs the code.

## 11. Steam linking ("Sign in through Steam")
Players link Steam on **Me** (profile) **→ Steam**. They sign in on Steam's own page (Vinq never sees their password), so a
linked account is verified. Vinq then shows their most-played games and lets them add matching games in one tap.

1. Run `migrations/0010_games_steam.sql`, then `0011_review_fixes.sql`, then `0012_rename_vinq.sql` if you haven't yet.
2. Get a free Steam Web API key: <https://steamcommunity.com/dev/apikey>. Sign in, type any domain name (for
   example your Supabase project domain `xxxx.supabase.co`), accept the terms, and copy the key.
   Your Steam account must have spent at least US$5 on Steam to get a key.
3. Install and link the Supabase CLI (see step 6.3) if you haven't yet, then, from the project folder:
   ```bash
   supabase secrets set STEAM_API_KEY=<your key>
   supabase functions deploy steam-link --no-verify-jwt
   ```
   The login (JWT) check must be off for this function: Steam sends the browser back to it without a Vinq login.
   `supabase/config.toml` already turns it off for `steam-link`; `--no-verify-jwt` does the same and is a safety
   net. The function checks the Vinq login itself for every other request and verifies every sign-in with Steam.
   (`SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are provided by Supabase automatically; don't set them.)
4. Try it in the app: **Me → Sign in through Steam**. The browser opens Steam's page, you sign in, then you come
   back to Vinq and it finishes linking. Linking is two steps on purpose: Steam's answer only proves who you are on
   Steam, and the app then confirms it from your own signed-in Vinq account (within 5 minutes). That way a forwarded
   or stolen link can't attach someone's Steam account to a different Vinq profile. If linking doesn't finish (for
   example you closed the browser), just tap the button again.

Notes:
- A player's library only shows if their Steam **Game details** privacy setting is **Public**. The app tells them how
  to change it.
- One Steam account can be linked to one Vinq profile.
- A linked Steam account is private in the same way as in-game IDs: only the player, accepted friends, people in a
  squad chat with them, and people they have sent a DM to can see it. Nobody else (not strangers, not anyone across
  a block). Steam names go through the profanity filter.
- "Refresh" from Steam works at most once every 5 minutes per player (`too_soon`).
- Steam linking is not shown in the web version of the app, only on phones.
- Errors: **Edge Functions → steam-link → Logs**. `not_configured` means the `STEAM_API_KEY` secret is missing.

## 12. Game list and artwork
- `games.category` is `competitive`, `story` or `casual` (shown as "Co-op & Casual"). Story games only appear in
  Squad Finder and lobbies when `is_coop` is true (`squadable` is computed from both).
- Artwork: games with a `steam_appid` automatically use their Steam store image. For other games (BGMI, Free Fire,
  Valorant…), upload an image (about 460×215, wide) to **Storage → game-art**, copy its public URL and put it in
  `games.logo_url`. Use official press-kit images from the publisher. Games without artwork show their emoji.
- To add a game, insert a row in **Table Editor → games** (or add it to `0010` and re-run it).

## Notes for developers
- In-game IDs live in `profile_game_ids`, not `profile_games`, so they stay private: only the player, accepted
  friends, members of a squad (group) chat with them, and people in a DM **where the player has sent at least one
  message** can read them (never across a block). Just opening a DM with `get_or_create_dm` is not enough.
  `steam_accounts` uses exactly the same rule (`gg_can_see_game_ids`). Rows are deleted with the matching
  `profile_games` row. IDs are max 64 characters with no control characters (line breaks, tabs…); `updated_at` is
  set by the server (users can insert `profile_id, game_id, in_game_id` and update `in_game_id` only).
- Saving a player's games: call `rpc('save_profile_games', { p_games })` instead of writing `profile_games` /
  `profile_game_ids` yourself. `p_games` is the full list (max 30) of `{ game_id, rank, role, play_status,
  in_game_id }`. Games not in the list are removed. `in_game_id`: `null` = keep the saved one, `''` = remove it,
  text = set it (spaces at the ends are trimmed). `rank` / `role` / `play_status` `''` count as none. Everything
  happens in one transaction: on bad input it raises an error with code `22023` (or `42501` when signed out / no
  profile) and nothing changes. Returns null.
- `find_squadmates` returns no one for single-player story games (`squadable = false`).
- `list_community_posts` search matches a spoiler post's title only, never its hidden body.
- Steam linking is two steps (see `docs/REVIEW_FIXES.md` §1): `steam_link_requests` has `steam_id`,
  `completion_code` and `verified_at`; the app finishes with `{ action: "complete", code }`. The table is service-role
  only. `steam_accounts.profile_url` must start with `https://steamcommunity.com/` and `avatar_url` with `https://`.
- `lfg_posts` rejects games where `squadable` is false.
- Expired LFG posts are not closed automatically. The app should query
  `.gt('expires_at', new Date().toISOString())` together with `status = 'open'`.
- `reports` has no SELECT permission. Insert without `.select()`.
- Accepting a join request must go through `rpc('accept_lfg_request')`, because it creates the group chat. The author can set a request to `declined` directly.
- Blocking someone automatically removes any friendship between you and declines pending LFG requests between you.
- Community RPCs (`list_community_posts`, `get_community_post`, `list_community_replies`) return `setof jsonb`, same as `find_squadmates`: supabase-js gives you an array of objects shaped like `CommunityPostSummary` / `CommunityReplyItem`. `toggle_post_gg` / `toggle_reply_gg` return one jsonb object (`GgToggleResult`); `set_solution` returns null.
- Community counters (`gg_count`, `reply_count`, `last_activity_at`) and `solved_reply_id` are server-maintained. Users can edit only `title`, `body`, `game_id` of their own post and `body` of their own reply. GGs go through the toggle RPCs only (you cannot GG your own content).
- Community posts and replies by someone you blocked (or who blocked you) are hidden everywhere, including direct table selects and realtime; replying across a block is rejected. `community_replies` is in the realtime publication.
- `updated_at` on community posts/replies changes only when the text (or game) is edited, so `updated_at > created_at` means "edited".
- `delete_my_account` deletes the user's DMs, then the auth user. Everything else cascades. The app removes the avatar file through the Storage API first, because Supabase doesn't allow deleting storage objects with SQL.
- Custom themes: the app never inserts into `custom_themes` or `theme_generations`; it calls
  `supabase.functions.invoke('generate-theme', { body: { prompt } })`. Players can select, rename (`name` only)
  and delete their own themes, and read their own `theme_generations`. `get_theme_quota()` returns
  `{ used, limit, remaining, resets_at, saved, saved_limit }` (`resets_at` is UTC ISO, e.g.
  `2026-11-30T18:30:00Z` = 1 Dec 00:00 IST). `begin_theme_generation` / `finish_theme_generation` /
  `theme_quota_for` are service-role only (used by the function; they also stop two parallel generations).
- `supabase/functions` is Deno code with its own `deno.json`; the app's root `tsconfig.json` excludes it.
  Pure theme logic (validation, contrast repair, denylists) is in `functions/_shared/themeSpec.ts` with no imports.
- Phase 2 (`0008`, `0009`): notifications are created only by server triggers; the app selects its own rows and may
  update `read_at` only (or call `mark_notifications_read`). Register devices with
  `rpc('register_push_token', { p_token, p_platform })` (reassigns the token to the caller); owners can also
  select/insert/update/delete their own `push_tokens` rows directly.
- `rate_teammate`, `get_player_stats`, `get_my_status`, `get_beta_metrics` return one jsonb object;
  `list_rateable_teammates` and `list_reports` return `setof jsonb`; `count_unread_notifications` returns an integer;
  `mark_notifications_read`, `resolve_report`, `unban_user`, `register_push_token` return null.
  `find_squadmates` rows now also carry `reputation: { level, ratings_received, top_tags }`.
- XP lives in `player_stats` (server only). It is event-based: deleting a lobby does not take back XP; un-GGs,
  re-ratings and changed solutions do. `select rebuild_player_stats();` recomputes everything from the tables.
- `app_events` / `app_errors` are insert-only for clients (no `.select()`). `profiles.banned_until` cannot be written
  by users. `reports.target_user_id` is filled by the server.



## Player feedback and the Discord link
- **Read feedback:** Table Editor → `feedback` (newest first: sort by `created_at`). Each row has the category
  (idea / bug / other), the message, app version and platform. Set `status` to `read` or `done` as you work through it.
  Players can only send feedback; nobody can read it from the app.
- **Discord invite:** the app opens `https://discord.gg/sQa6fnPhw` from Me → Feedback & community and the Community tab.
  To change it, set `EXPO_PUBLIC_DISCORD_INVITE` (in `.env` locally and as an Expo environment variable for builds),
  then ship an update. Make the invite **never expire** in Discord (Server → Invite People → Edit invite link).

## Scrims (`0014`, `0015`)
- Run `migrations/0014_scrims.sql` and then `0015_scrim_streams.sql` before shipping the app build with Scrims. Contract: `docs/SCRIMS.md`.
- **Which games:** `games.scrims_enabled` (on for `valorant` and `cs2`). Turn another game on with
  `update games set scrims_enabled = true where id = 'game_id';`. Re-running `0014` never changes it back.
- All writes go through RPCs (`create_team`, `post_scrim`, `respond_scrim_request`, …). Players cannot insert or edit
  `teams`, `team_members`, `team_invites`, `scrims`, `scrim_requests`, `scrim_lobby` or `scrim_reports` directly.
- **Disputes:** when the two captains report different scores the scrim becomes `disputed`. Find them with
  `select * from scrims where status = 'disputed';`, look at both rows in `scrim_reports` (screenshots), then as a
  moderator in the app, or in SQL Editor: `select resolve_scrim_dispute('<scrim id>', 2, 1);` (host score, opponent score).
- A captain who leaves hands the team to the longest-serving member. When the last member leaves, the team is
  deleted and its upcoming open/booked scrims are cancelled (old scrims stay, with the team shown as removed).
- The scrim chat is a normal group chat, so both rosters can see each other's in-game IDs (same rule as squad chats).

## Tournaments (`0016`)
- Run `migrations/0016_tournaments.sql` (after `0014` and `0015`) before shipping the app build with Tournaments.
  Contract: `docs/TOURNAMENTS.md`.
- **Organisers:** players apply in the app (account 30+ days old). Moderators see `organiser_application`
  notifications and approve/reject in the app, or in SQL Editor:
  `select review_organiser_application('<application id>', true, 'Welcome');`. Remove a badge with
  `select revoke_organiser('<profile id>');` (their tournaments stay; a moderator can cancel them with
  `select cancel_tournament('<tournament id>');`).
- All writes go through RPCs. Players cannot insert or edit `organiser_applications`, `organisers`, `tournaments`,
  `tournament_teams`, `tournament_rosters`, `tournament_matches` or `tournament_match_reports` directly.
- **Lobby details are private:** `tournament_matches.lobby_info` has no SELECT grant for players, so the app must
  list the other columns by name (`select *` on `tournament_matches` fails) and read the lobby with
  `get_match_lobby`. If you add a column to `tournament_matches`, add it to the `grant select (…)` list too.
- **Disputes:** `select * from tournament_matches where status = 'disputed';`, check both rows in
  `tournament_match_reports`, then the organiser sets the result in the app, or a moderator / SQL Editor runs
  `select resolve_match('<match id>', 2, 1);` (team A score, team B score). Nobody on either team can resolve.
- Starting builds the whole bracket at once: teams that didn't check in become `no_show`, seeds follow scrim
  reliability, top seeds get byes, and every match with two known teams gets a group chat (both rosters + organiser).

## Clips and Party (`0017`)
- Run `migrations/0017_clips_party.sql` (after `0016`) before shipping the app build with Clips and the Lobby.
  Contract: `docs/CLIPS_AND_PARTY.md`.
- Clips are links only (https YouTube videos/Shorts, Twitch clips/videos, Medal clips); Vinq stores no video.
  Limits: 10 clips per player per 24 hours, 30 comments per hour, the same video only once per player.
- All writes go through RPCs (`post_clip`, `toggle_clip_gg`, `add_clip_comment`, `invite_to_party`, …). Players
  cannot insert or edit `clips`, `clip_ggs`, `clip_comments`, `parties`, `party_members` or `party_invites` directly.
- Deleting a clip or comment (by the player or by a moderator's **Remove content**) only sets `removed_at`; the row stays
  for moderation. Clips and clip comments can be reported (`target_type` `clip` / `clip_comment`).
- Put a clip back: `update clips set removed_at = null where id = '<clip id>';`
- A party leader who leaves hands the party to the longest-serving member; the last member leaving deletes it.

## Hardening and clip checks (`0019`)
- Run `migrations/0019_hardening.sql` (after `0018`) **before** publishing the app build that shows its error messages.
  It is safe to run again and does not delete data. Re-run it after any older migration you run again (for example `0009`),
  because 0019 replaces `gg_clean_text`. What it changes and why: `docs/SECURITY.md`.
- Errors the app can show: `rate_limited` (too many posts/messages/invites in a short time) and `blocked_content` (the text
  contains a severe slur or hate phrase). Both come with `SQLSTATE P0001`; the `hint` repeats the code and `details` is a sentence
  for players. Everyday swearing is still only masked (`f***`), as before.
- **Blocked terms** are a table you control as a moderator (Table Editor → `gg_blocked_terms`, or SQL):
  `insert into gg_blocked_terms (term, severity, category) values ('someterm', 'block', 'slur');`
  (`severity` is `block` = reject, or `flag` = allow but list in `content_flags` / `content_flag_offenders` for moderators).
  Leetspeak, spaced-out letters and stretched letters are matched automatically. Rejected attempts are written to the Postgres log
  (Dashboard → Logs → Postgres, search `blocked_content`).
- **Clip checks** (`check-clips` Edge Function): checks the 50 clips checked longest ago and hides dead or private ones from the feeds.
  1. `supabase secrets set CHECK_CLIPS_SECRET=<a long random string>`
  2. `supabase functions deploy check-clips` (`config.toml` already turns the JWT check off; the secret protects it)
  3. Call it every few hours, for example from a scheduled GitHub Action:
     `curl -fsS -X POST -H "x-gg-cron-secret: $CHECK_CLIPS_SECRET" https://<ref>.functions.supabase.co/check-clips`
  Answer: `{ "checked": 50, "available": 48, "unavailable": 1, "unknown": 1 }`. `unknown` = the site did not answer; those clips are
  left as they are. A clip that comes back online reappears by itself. Twitch clip pages answer 200 even for some deleted
  clips, so Twitch removals can be missed.
- **Keep-alive**: `select ping();` (or `POST /rest/v1/rpc/ping` with the anon key) does a harmless read; a scheduled GitHub
  Action can call it every few days so the free project does not pause.
- **Tests**: `supabase/tests/run.sh` builds a scratch PostgreSQL with Supabase stand-ins, applies `0001` → `0020` (and `0020`
  again), and runs `hardening_test.sql` and `round2_test.sql`. Edge function tests: `cd supabase/functions && deno test`.

## Round 2 (`0020`)
- Run `migrations/0020_round2.sql` (after `0019`). Safe to run again, deletes nothing. **Order matters for one change:** it makes
  `profiles.banned_until` unreadable for other players (column-level SELECT), so an app build that still does
  `from('profiles').select('*')` gets `permission denied`. Publish the build that names its profile columns and calls
  `get_my_profile()` first, then run 0020 (the other parts of 0020 are additive and old builds ignore them).
- App RPCs (all `authenticated` only):
  - `get_clip_feed_page(p_feed, p_game_id, p_limit, p_cursor jsonb)` and
    `list_community_posts_page(p_sort, p_kind, p_game_id, p_search, p_limit, p_cursor jsonb)` return
    `{ "items": [...], "next_cursor": {...} | null }`. Pass `next_cursor` back unchanged; `null` means no more pages.
  - `get_my_profile()` returns your full profile row as `jsonb`.
  - `get_notification_prefs()` / `set_notification_prefs(p_muted_types, p_quiet_start, p_quiet_end, p_timezone, p_push_enabled)`
    return `{ muted_types, quiet_start "HH:MM"|null, quiet_end, timezone, push_enabled, updated_at }`.
  - Moderators: `list_content_flags(p_status 'open'|'reviewed', p_limit, p_offset)` and
    `resolve_content_flag(p_flag_id, p_action 'dismiss'|'warn'|'ban_1d'|'ban_7d')`. Blocked terms: use the `gg_blocked_terms` table
    directly (moderator RLS from 0019).
- **steam-link**: only `vinq://` redirects are accepted. For Expo Go development on a *non-production* project set
  `supabase secrets set STEAM_ALLOW_EXPO_REDIRECTS=true`; leave it unset in production.
- **Backups**: `.github/workflows/backup.yml` (weekly, encrypted). Setup and restore drill: `docs/BACKUPS.md`.
