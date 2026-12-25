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
- `gg_clean_text` (used by every RPC and masking trigger since 0009) now runs the check before masking, so messages, LFG,
  community posts / replies, profile names and bios, clips, clip comments, team / scrim / tournament / organiser text are all
  covered without changing those functions. Extra guard triggers cover `username`, team names, scrim notes / requests,
  tournament text, organiser applications and theme renames. Steam display names are only masked (they come from Steam and must
  never make linking fail).
- Severity `block` rejects; severity `flag` (e.g. "kys") is allowed and written to `content_flags` for moderators
  (`content_flag_offenders` lists repeat offenders). Only moderators can read or edit `gg_blocked_terms` and `content_flags`.
- Limits you should know about: a rejected write rolls back its whole transaction, including any log row, so **rejected attempts
  are logged to the Postgres log** (`blocked_content user=… source=… category=…`), not to a table. Devanagari-script abuse is
  still only masked (0009 list), not rejected. Moderators writing a review note that quotes a slur will also be refused.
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

## Age and parental consent (migration 0021)

Minimum age 13; players aged 13–17 need a parent's approval. All of it is enforced in the database, not only in the app.

### Data
- `profiles.birth_month` (first day of the month; the day is never asked), `age_band`, `consent_status`, `terms_version`,
  `terms_accepted_at`, `consent_locked_by`. **Private**: not in any column grant, so players can neither read nor write
  them. The owner reads them through `get_my_profile()` / `get_my_consent()`. `find_squadmates` strips them.
- A teen counts as an adult as soon as `birth_month` says so (computed on read); `get_my_consent()` updates the columns.
- Age is conservative: a birthday counts only after the whole birth month has passed, on the clock of UTC−12.
- Existing players have no birth month and are treated as "must complete the age step" (`age_required`).

### The gate
`gg_require_social` (band known, and adult or approved teen) is applied by `BEFORE` triggers named `<table>_a0_…` and inside
`get_or_create_dm` and `find_squadmates`: clips, comments, GGs, community posts / replies (and edits), messages, lobbies and
join requests, friend requests, parties, teams, scrims, tournaments, organiser applications, teammate ratings and the text /
link fields of those. Blocks, reports, feedback, deletes and declines are not gated. Bans keep their own existing checks.
Server code without a player JWT (service role) is not gated.

### Teens and adults are separate communities
- **Reads** (restrictive RLS policies plus the same filter inside the `SECURITY DEFINER` read RPCs): posts, replies, clips and
  comments are visible to their author, to players of the same band (when the author is an adult or an approved teen) and to
  moderators. Player cards, games, lobbies, teams, rosters, tournaments and scrims follow the same rule, and are also visible
  to accepted friends and, for a child's card, to the parent. A player who has not done the age step sees only their own
  things and friends' cards, and nobody else sees theirs.
- **Writes**: no comment, reply, GG or rating across bands (the refusal for content is the ordinary "not found"); no new
  friend request, DM, party or team invite or lobby request across bands. A tournament takes only teams whose every player is
  approved and in the organiser's band; a match chat holds only that band; a scrim needs both rosters in one band when it is
  requested and again when it is accepted. In-game IDs and Steam are not revealed across bands by a shared chat.
- **Friends from before** keep their DM, player cards and in-game IDs, and may share a party or lobby chat if the newcomer is
  friends with everyone of the other band. They do not see each other's posts or clips.
- **Old chats and shared groups**: in the chat list and party, someone you may not see is just "Player" (no name, picture,
  preview or unread badge), and team stats of a hidden team are "not found". Nobody outside the teen community can read
  messages a teen wrote (friends, the parent and moderators excepted); a teen can still read what an adult sent, to report it.
- **Notifications**: none are created or shown between a teen and an adult who are not friends (moderation notices
  excepted).
- **No minor-status oracle**: the visibility helpers live in schema `gg_private`, which the API does not expose. Contact
  RPCs answer `age_band_mismatch` identically for a teen, an unapproved player, a player without an age, a block and an
  unknown id. Forged ids on telemetry inserts get the ordinary RLS refusal.
- **Losing approval** (or finishing the age step as a teen without it) removes the player from parties, teams, group chats,
  open tournament rosters and lobby requests, closes their lobbies and cancels pending invites and friend requests.
- `app_events` rows for under-18s are dropped and earlier ones deleted; crash reports are stored without the account id.

### Parental consent
- Code: 10 characters from 31 symbols (31^10 ≈ 8.2 × 10^14), from `gen_random_uuid()` randomness with rejection sampling,
  stored as SHA-256, valid 48 hours, single use, one per teen, 5 new codes per hour.
- Guessing: 10 attempts an hour per parent and 300 an hour across all accounts (wrong codes return `{ok:false}` so the
  attempt is counted). With 10,000 codes open at once, the chance of anyone hitting any of them is under 1 in 5 million.
- The approving account must be in the adult band, not paused, **at least 7 days old** and have a **confirmed email**. Its age
  in days is recorded with the consent. "Confirm email" must be on in Supabase Auth, or the email check means nothing.
- A parent can approve up to 4 children, list them, withdraw approval and delete their account. These rights belong to the
  parent of the single active consent and end at 18.
- **After a withdrawal only that parent can approve again** (also if their account is later deleted). Support can lift this
  with `moderator_release_consent_lock(child, reason)` after checking who is asking. Older parents never regain control.
- Moderator functions (`moderator_set_birth_month`, `moderator_release_consent_lock`) need a reason, are written to
  `gg_moderation_actions`, and nobody can change their own birth month. A correction to adult closes the consent.

### Deletion and clean-up
- `gg_delete_account` (used by the player, a parent and the purge) queues the avatar in `pending_storage_deletions`; a
  service-role job must delete those files through the Storage API and set `processed_at`. **Until that job runs, files stay.**
- `purge_incomplete_signups(7)` (service role; schedule it daily) deletes sign-ups older than 7 days with no profile, or with
  no age step if created after 0021 was applied. It never removes pre-existing profiles or moderators. Schedule it only once
  the released app has the age step, or people on an older build will be removed.

### Known limits (not solved by SQL)
1. **This is not "verifiable consent".** Age is self-declared and the parent is not identity-checked: a child can lie, or make
   a second "adult" account, confirm its email, wait 7 days and approve themselves. A DigiLocker or manual verification step
   is still needed before the DPDP obligations apply (about May 2027): see [launch/README.md](launch/README.md).
2. A teen can delete the account and register again, which drops a withdrawal lock; an under-13 answer is deliberately not
   recorded, so the same person can retry with another date. The app should remember a refusal on the device.
3. The 300-an-hour limit is shared: someone with about 30 week-old accounts could use it up and delay other parents' approvals.
4. A locked teen can still read DMs they already had; they cannot send. Someone who turns 18 stays in the parties,
   teams and group chats they were in, and teens there can still read what they write.
5. Card edits by an unapproved teen are not gated (others cannot see the card, friends excepted). Steam linking, in-game IDs
   and AI themes are not gated: the app should hide them until approval.
6. Account deletion still removes the whole DM thread, including the other person's messages (unchanged, disclosed in the
   privacy policy; open decision in [launch/README.md](launch/README.md)).

## How to check it yourself
`supabase/tests/run.sh` (needs a local PostgreSQL 16) applies `0001` → `0021`, applies `0021` a second time, runs
`hardening_test.sql` (regression on the final schema), `round2_test.sql` (pagination, profile privacy, notification preferences,
moderator tools) and `age_consent_test.sql` (age step, consent, teen safety, visibility, parent rules, telemetry, deletion,
purge). `hardening_test.sql` covers: rate limits, slurs (including leetspeak, spaced, accented and zero-width variants), clean words that must
pass, clip availability, anonymous access, RLS / grants / `search_path` / view audits, and the app requests (voice link, event names).
