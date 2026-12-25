# Security review and hardening (migrations 0019 and 0020)

Scope: every table, policy, grant and function created by migrations `0001`–`0018`, checked in a scratch PostgreSQL
with Supabase-style roles (`supabase/tests/run.sh`, 180 checks). Everything below marked **fixed** is in
`supabase/migrations/0019_hardening.sql`, which is safe to run again and deletes no data.

## What was already good
- RLS is enabled on every table; clients have table privileges only where the app needs them (many with column lists).
- No policy lets a player write another player's row. The few cross-user updates are intentional: a post author declining a
  join request, a thread owner deleting replies, an addressee accepting a friend request.
- Every `SECURITY DEFINER` function sets `search_path`, and every app RPC checks `auth.uid()` (or the moderator / organiser
  check). `get_beta_metrics`, `list_reports`, `resolve_report`, `unban_user` are moderator-only inside the function body.
- `steam_link_requests`, `moderators`, `reports`, `feedback`, `player_stats` and the push throttle table have no client access;
  `push_tokens` and notifications are readable only by their owner; the helper functions used in policies only answer about the caller.

## Findings and fixes
| # | Finding | Severity | Status |
| --- | --- | --- | --- |
| 1 | `public.rls_auto_enable()` (created in the dashboard, not in a migration) is `SECURITY DEFINER` and callable by `anon` and `authenticated` through `/rest/v1/rpc` | Medium | **Fixed**: EXECUTE revoked (only if the function exists) |
| 2 | Internal helpers were callable by every signed-in player: `gg_clean_text` (lets anyone probe the word list), `gg_level`, `gg_preview`, `gg_route`, `gg_top_tags`, `gg_reason_label`, two trigger functions | Low | **Fixed**: EXECUTE revoked from `authenticated`. Helpers used by RLS policies keep it (Postgres evaluates policies as the caller); all of them only answer about the caller (`is_blocked_between`, `is_moderator`, `gg_can_see_game_ids`, …), checked by tests |
| 3 | Postgres gives `PUBLIC` EXECUTE on new functions, and Supabase's default privileges also grant `anon`/`authenticated`; later migrations relied on each file remembering to revoke | Medium | **Fixed**: a catch-all loop revokes EXECUTE from `PUBLIC` and `anon` on **every** function in `public`; only `ping()` is granted back to `anon`. Default privileges for new functions no longer grant `anon`/`authenticated`. Test: anon can execute no function except `ping()` |
| 4 | Some invoker functions had no `search_path` (linter: "function search path mutable") | Low | **Fixed**: pinned to `public` |
| 5 | `anon` could insert crash reports (`app_errors`) without any cap, so one script could fill the database; per-player `app_events` also uncapped | Medium | **Fixed**: extra rows are silently dropped beyond 120 crash reports per minute (global) and 300 events per hour per player. Sign-out crash reporting still works |
| 6 | Several write paths had no rate limit: scrims, scrim requests, teams, team invites, tournaments, tournament registration, party invites, organiser applications, community posts / replies, chat messages, LFG posts / requests, friend requests, reports | Medium | **Fixed**: see the table below |
| 7 | Only a mild word *mask* existed; slurs and hate phrases were stored (masked) instead of refused | Medium | **Fixed**: severe terms are rejected, see "Toxicity filter" |
| 8 | `steam_link_requests.redirect_to` only allowed `gg://`, `exp://`, `exps://`, but the app scheme is `vinq://`, so Steam linking from a `vinq://` build would be refused | Medium (bug) | **Fixed**: `vinq://` allowed |
| 9 | Supabase default grants on sequences (and on any table a future migration forgets to revoke) reach `anon` | Low | **Fixed**: `anon` loses every sequence and every table privilege except the column-limited `app_errors` insert |
| 10 | Views | none | There are no views in `public`. The new one (`content_flag_offenders`) is `security_invoker`, and the sweep sets that on any future view |
| 11 | Vault secrets (push URL and secret) | none | Not readable through the API. 0019 also revokes `anon`/`authenticated` on the `vault` schema where the migration role is allowed to |

### Rate limits (error `rate_limited`)
One helper, `gg_rate_check(player, action, limit, window)`, backed by `gg_rate_events` (no client access). A rejected or
failed write is never counted. Change the numbers in the list near the top of section 1 of the migration and re-run it.

| Action | Limit | Action | Limit |
| --- | --- | --- | --- |
| Community posts | 10 / hour | Scrims | 6 / hour |
| Community replies | 30 / 10 min | Scrim requests | 20 / hour |
| Chat messages | 60 / minute | Teams created | 5 / day |
| Clips | 10 / hour (RPC: 10 / day) | Team invites | 30 / hour |
| Clip comments | 30 / 10 min (RPC: 30 / hour) | Tournaments | 3 / day |
| Party invites | 20 / hour | Tournament registrations | 10 / hour |
| Party voice link changes | 10 / hour | Organiser applications | 3 / day (RPC: 7-day cooldown) |
| LFG posts / join requests | 10 / hour, 30 / hour | Friend requests, reports | 30 / hour, 20 / hour |

Error shape: message exactly `rate_limited`, SQLSTATE `P0001`, `hint` `rate_limited`, `details` a sentence such as
"You're doing that too often. Try again in about 5 minutes."

### Toxicity filter (error `blocked_content`)
- `gg_text_norm` lowercases, strips accents and zero-width characters, maps look-alike Cyrillic letters, leetspeak
  (`0 1 3 4 5 7 @ $`, and `!` inside a word) and joins spaced-out letters (`n.i.g.g.e.r`). Digits only change inside tokens that
  contain a letter, so `455` or `5v5` are untouched.
- Terms (`gg_blocked_terms`) match **whole words or phrases only**, with stretched letters and an optional plural `s`.
  `class`, `assassin`, `Scunthorpe`, `Essex`, `Niger`, `Niki Lauda` pass (tests).
- `gg_clean_text` (used by every RPC and masking trigger since 0009) runs the check first, so messages, LFG,
  community posts / replies, profile names and bios, clips, clip comments, team / scrim / tournament / organiser text are all
  covered without changing those functions. Extra guard triggers cover `username`, team names, scrim notes / requests,
  tournament text, organiser applications and theme renames. Steam display names are only masked (they come from Steam and must
  never make linking fail).
- Severity `block` rejects; severity `flag` (e.g. "kys") is allowed and written to `content_flags` for moderators
  (`content_flag_offenders` lists repeat offenders). Only moderators can read or edit `gg_blocked_terms` and `content_flags`.
- Limits you should know about: a rejected write rolls back its whole transaction, including any log row, so **rejected attempts
  are logged to the Postgres log** (`blocked_content user=… source=… category=…`), not to a table. **Since 0021 mild words are
  stored as typed**; only the severe entries of the 0009 list (slurs, Devanagari abuse the term list cannot express) are still
  masked, and the app hides mild words on screen (`get_filter_words()`). Moderators writing a review note that quotes a slur will also be refused.
  There is no separate blog table: blogs are community posts and are covered.

## Open items (not fixed by SQL)
1. **Leaked password protection is off** (Dashboard → Authentication → Attack Protection). Switch it on; it is a dashboard-only setting.
2. **`pg_net` is installed in schema `public`.** Left as is (moving it breaks the push trigger and the advisor only warns).
3. ~~`profiles.banned_until` is readable by every signed-in player~~ **fixed in 0020** (see "Round 2" below). Old app builds that
   still call `select('*')` on `profiles` get `permission denied` until they are updated.
4. Twitch clip pages can answer 200 for removed clips, so `check-clips` can miss Twitch removals (YouTube and Medal are reliable).
5. A device that knows another player's exact push token can re-register it under its own account (the token is a secret
   the other player never shares; accepted risk, same as 0008's design).
6. 0019 replaces `gg_clean_text`. If you re-run `0009` later, run `0019` again afterwards.

## Round 2 (migration 0020)

### Profile privacy: column-level SELECT
Before 0020 any signed-in player could `select *` any profile, including `banned_until` (who is paused, and until when).
`0020_round2.sql` now does `revoke select on public.profiles from authenticated` and grants SELECT on these columns only:

**Safe (readable for every player):**
`id, username, display_name, avatar_url, bio, region, languages, play_style, has_mic, play_times, created_at`

**Not readable directly:** `banned_until` (the only sensitive column today; email lives in `auth.users`, which the API never exposes).
The grant is an allow-list: a column added later stays private until it is added to the grant on purpose.

- The player's own full row (including `banned_until`) comes from the RPC `get_my_profile()` → `jsonb` (or `null` before onboarding
  has created the profile). `get_my_status()` still reports only the active ban and the moderator flag.
- Consequence for clients: `select('*')` on `profiles` now fails with `42501 permission denied for table profiles` (PostgREST expands `*`
  to every column). Name the columns, in direct selects and in embedded selects (`author:profiles!author_id(id, username, ...)`).
  Insert and update keep their own column lists (0002 / 0009); `banned_until` can never be written by a player.
- Checked: no SECURITY INVOKER function, view or RLS policy reads `profiles`, so nothing else relies on the old table-wide grant.
  Definer functions (feeds, squad finder, party, moderation) run as the owner and are unaffected. Moderators see a player's active
  ban through `list_content_flags` / `list_reports`.
- Release order: ship the app build that names its columns and uses `get_my_profile()` **before** running 0020 (or accept that
  older builds cannot load their profile until updated).

### Notification preferences
`notification_prefs` (owner-only RLS, writes only through `set_notification_prefs`, which validates types and the IANA time zone).
The inbox row is always created; `gg_dispatch_push` asks `gg_should_push(recipient, type)` and skips only the push when push is off,
the type is muted, or the recipient's local time is inside quiet hours (windows may cross midnight). Both internal functions are
closed to `anon` / `authenticated`.

### Moderator tools
`list_content_flags` and `resolve_content_flag` (`dismiss`, `warn`, `ban_1d`, `ban_7d`) call `gg_require_moderator()` first, refuse
a second resolution of the same flag, never shorten an existing longer ban, and cannot ban the moderator themselves.
Blocked terms need no RPC: from 0019 moderators already have select / insert / update / delete on `gg_blocked_terms` through RLS
(non-moderators see no rows and cannot write; covered by tests).

### Pagination
`get_clip_feed_page` and `list_community_posts_page` apply the same block / availability / spoiler filters as the offset RPCs
(which stay for older builds). The cursor is opaque `jsonb`; the "hot" score is computed at a fixed `as_of` carried in the cursor.

### Steam link redirects
`steam-link` accepts only `vinq://` redirects. `exp://` and `exps://` (Expo Go) are accepted only when the function secret
`STEAM_ALLOW_EXPO_REDIRECTS=true` is set (development projects only; leave it unset in production). The check runs at `start` and
again at the callback, so a request stored while the flag was on is not honoured after it is switched off.

### Backups
Weekly encrypted `pg_dump` (GitHub Actions artifact, 90 days). The repository is public, so the dump is GPG-encrypted before upload:
`docs/BACKUPS.md`.

## Age and content settings (migration 0021)

Minimum age 13, self-declared. Teens (13–17) and adults share one community; the rules below are common teen-safety
defaults, enforced in the database.

### Age step
- `profiles.birth_month` (first day of the month; the day is never asked), `age_band` (`adult` / `teen`), `terms_version`,
  `terms_accepted_at`. **Private**: not in any column grant. The owner reads them through `get_my_profile()`;
  `get_safety_prefs().age_band` is the band in force (a teen counts as an adult as soon as `birth_month` says so).
- Under 13 is refused (`under_13`) and nothing is stored. The month is set once; only
  `moderator_set_birth_month(player, year, month, reason)` corrects it (audited, never your own).
- Until the step is done, social writes are refused with `age_required` (triggers `<table>_a0_age_gate`, plus
  `get_or_create_dm` and `find_squadmates`). Reading, blocking, reporting, deleting and declining stay open.

### Settings (`user_safety_prefs`, read-only to its owner; written by `set_safety_prefs`)
| Setting | Adult default | Teen default |
| --- | --- | --- |
| `filter_language` | on | on (can be switched off) |
| `show_sensitive` | off (can be switched on) | off, cannot be switched on |
| `dm_policy` | `everyone` | `friends` (can be changed) |

- **Friends-only DMs** (`dm_not_allowed`): a non-friend cannot open a thread, or write in one the player has never written
  in. Once the player has written, the thread stays open until they block. Group chats are not affected.
- **Sensitive content** (`is_sensitive` on clips, posts, replies): not returned to teens, or to players without the age step,
  by the feed and list RPCs or by direct table reads (restrictive RLS). Adults get it with the flag and the app blurs it.
  Authors set the flag; moderators set or clear it with `set_content_sensitive` (audited), and a flag they set cannot be
  removed by the author.
- **Language filter** is applied by the app; severe language is blocked for everyone (above).

### Data and clean-up
- No `app_events` for under-18s (earlier ones are deleted at the age step); crash reports are stored without the account id.
- `gg_delete_account` queues the avatar in `pending_storage_deletions`; the `maintenance` Edge Function deletes the files.
- `purge_incomplete_signups(7)` (service role) removes sign-ups older than 7 days with no profile, or with no age step if
  created after 0021 was applied. It never removes pre-existing profiles or moderators.

### Known limits
1. Age is self-declared: anyone can enter another birth month, or delete the account and register again. An under-13 answer
   is not recorded, so the app should remember a refusal on the device.
2. There is **no parental consent**. India's DPDP obligations (about May 2027) need this revisited:
   see [launch/README.md](launch/README.md).
3. Adults can see teens' public profiles and content, send them friend requests and party or team invites, and share group
   chats. Protection is blocking, reporting and the friends-only DM default.
4. Being refused with `dm_not_allowed` suggests, but does not prove, that a player is under 18 (adults can choose it too).
5. Account deletion still removes the whole DM thread, including the other person's messages (open decision in
   [launch/README.md](launch/README.md)).

## How to check it yourself
`supabase/tests/run.sh` (needs a local PostgreSQL 16) applies `0001` → `0021`, applies `0021` a second time, runs
`hardening_test.sql` (regression on the final schema), `round2_test.sql` (pagination, profile privacy, notification preferences,
moderator tools) and `age_content_test.sql` (age step, settings, DMs, words, sensitive content, telemetry, deletion, privileges). `hardening_test.sql` covers: rate limits, slurs (including leetspeak, spaced, accented and zero-width variants), clean words that must
pass, clip availability, anonymous access, RLS / grants / `search_path` / view audits, and the app requests (voice link, event names).
