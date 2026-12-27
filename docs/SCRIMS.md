# Scrims (Phase 1: free scrims)

Teams post scrims (practice matches) for **VALORANT** and **Counter-Strike 2**. Another team requests
the slot, the host accepts, both rosters get a group chat, check in, play in-game, and both captains
report the result. No money changes hands in Phase 1.

Games are enabled per row with `games.scrims_enabled` (true for `valorant` and `cs2`), so more games
can be added later without a code change.

## Flow

```
post_scrim ──► open ──request_scrim──► (requests) ──respond_scrim_request(accept)──► booked
                 │                                                                 │
             cancel_scrim                         check_in_scrim (T-30 min … T+15 min)
                 ▼                                                                 │
             cancelled ◄──────────── cancel_scrim (late if < 2 h before) ──────────┤
                                                                                   │
            no_show ◄── claim_scrim_no_show (T+15 min, I checked in, they didn't) ─┤
                                                                                   ▼
                       report_scrim_result by both captains: same score → completed
                                                             different     → disputed
                       booked ≥ 2 h after start ──escalate_scrim (captain)──► disputed
                       disputed ──resolve_scrim_dispute (moderator)──► completed
```

An `open` scrim whose `scheduled_at` has passed is shown as expired (not stored).

## Tables (migration 0014_scrims.sql)

| table | purpose |
|---|---|
| `games.scrims_enabled boolean` | which games support scrims |
| `teams` | `id, game_id, name (3–32), tag (2–5, A–Z0–9, stored upper), region, captain_id, created_at`. Unique name and tag per game (case-insensitive). |
| `team_members` | `team_id, profile_id, game_id (denormalised), role ('captain'|'player'|'sub'), joined_at`. One team per player per game. Max 7 members. |
| `team_invites` | `id, team_id, profile_id, invited_by, status ('pending'|'accepted'|'declined'|'cancelled'), created_at` |
| `scrims` | `id, game_id, host_team_id, opponent_team_id, region, scheduled_at, format ('bo1'|'bo3'|'bo5'), rank_min, rank_max, notes (≤200), status ('open'|'booked'|'completed'|'disputed'|'cancelled'|'no_show'), host_checked_in_at, opp_checked_in_at, host_score, opp_score, no_show_team_id, cancelled_by_team_id, late_cancel, conversation_id, created_by, created_at, updated_at` |
| `scrim_requests` | `id, scrim_id, team_id, message (≤140), status ('pending'|'accepted'|'declined'|'withdrawn'), created_by, created_at`; unique (scrim_id, team_id) |
| `scrim_lobby` | `scrim_id, info (≤300), updated_by, updated_at` — party code / server details, readable only by both rosters |
| `scrim_reports` | `scrim_id, team_id, host_score, opp_score, screenshot_url, reported_by, created_at`; PK (scrim_id, team_id) |

Reads: `teams`, `team_members`, `scrims` are readable by any signed-in user. `scrim_requests` by
members of the host or requesting team. `team_invites` by the invitee and team members.
`scrim_lobby` by members of both teams. `scrim_reports` by members of both teams and moderators.
**All writes go through the RPCs below** (no direct insert/update/delete).

## RPCs (all `security definer`, `search_path = public`, signed-in users only)

| function | who | notes |
|---|---|---|
| `create_team(p_game_id, p_name, p_tag, p_region) → uuid` | anyone | caller becomes captain; game must be scrims-enabled; caller not already on a team for that game |
| `invite_to_team(p_team_id, p_profile_id) → uuid` | captain | not blocked either way; invitee not on a team for that game; roster < 7; notifies |
| `respond_team_invite(p_invite_id, p_accept) → void` | invitee | accept re-checks the rules and joins as `player` |
| `remove_team_member(p_team_id, p_profile_id) → void` | captain | cannot remove self |
| `leave_team(p_team_id) → void` | member | captain leaving hands captaincy to the longest-serving member; last member leaving deletes the team and cancels its open scrims |
| `post_scrim(p_team_id, p_scheduled_at, p_format, p_rank_min, p_rank_max, p_notes) → uuid` | captain | team needs ≥ 5 members; time between now + 15 min and now + 14 days; max 5 upcoming open/booked per team; region = team region |
| `request_scrim(p_scrim_id, p_team_id, p_message) → uuid` | captain of requesting team | same game, not the host, scrim open and upcoming, ≥ 5 members, captains not blocked; notifies host captain |
| `withdraw_scrim_request(p_request_id) → void` | captain of requesting team | |
| `respond_scrim_request(p_request_id, p_accept) → uuid` | host captain | accept: scrim → booked, other pending requests declined, group chat for both rosters created (returned), lobby row created, notifies |
| `cancel_scrim(p_scrim_id) → void` | host captain (open/booked) or opponent captain (booked) | `late_cancel` when booked and < 2 h before start; notifies the other captain |
| `check_in_scrim(p_scrim_id) → void` | any member of either team | booked, from 30 min before to 15 min after start |
| `set_scrim_lobby(p_scrim_id, p_info) → void` | either captain | booked |
| `report_scrim_result(p_scrim_id, p_host_score, p_opp_score, p_screenshot_url) → text` | either captain | booked and started; scores valid for the format (bo1 1–0, bo3 2–0/2–1, bo5 3–0/3–1/3–2); returns new status |
| `claim_scrim_no_show(p_scrim_id) → void` | captain of the team that checked in | ≥ 15 min after start, other team not checked in |
| `escalate_scrim(p_scrim_id) → void` | either captain | booked and ≥ 2 h after the start (nobody finished it): → disputed, for a moderator |
| `resolve_scrim_dispute(p_scrim_id, p_host_score, p_opp_score) → void` | moderator | disputed → completed; not for a scrim the moderator's own team played |
| `get_team_stats(p_team_id) → jsonb` | anyone | `{ played, wins, losses, no_shows, late_cancels, reliability }` (reliability 0–100 or null) |

Notification times use the region's main time zone (IST, GST, SGT) or UTC for regions that span
many zones; the app always shows the player's local time. Notifications use the new types `team_invite`, `scrim_request`, `scrim_update`, routed to
`/teams/[id]` or `/scrims/[id]`.

## Streaming (migration 0015_scrim_streams.sql)

Opt-in per scrim. New columns on `scrims`: `stream_allowed`, `stream_url` (https YouTube / Twitch
only), `featured_at`.

| function | who | notes |
|---|---|---|
| `set_scrim_streaming(p_scrim_id, p_allowed) → void` | host captain | ON only while open and before any team has requested (so requesting teams agree knowingly); OFF any time before the start (also clears the link) |
| `set_scrim_stream_url(p_scrim_id, p_url) → void` | either captain | booked / completed / disputed, `stream_allowed` required; null or '' clears; notifies the other team |
| `set_scrim_featured(p_scrim_id, p_featured) → void` | moderator | featured scrims show at the top of the board |

The app shows **LIVE · YouTube** from the start time for 4 hours while a booked scrim has a link.
Streaming guidance shown to captains: stream from an observer slot with a 2–5 minute delay, team
voice off stream unless players agree, no copyrighted music, no Riot/Valve logos.

## Team admin, challenges and the ladder (migration 0034_team_admin_and_ladder.sql)

**Team admin** (captain only, from Team → Edit team, `src/app/teams/edit.tsx`):

| function | notes |
|---|---|
| `update_team(p_team_id, p_name, p_tag, p_region) → void` | same rules as `create_team`; name / tag unique in the game (excluding this team) |
| `set_team_member_role(p_team_id, p_profile_id, p_role) → void` | `player` / `sub` for anyone else; `captain` hands captaincy over (the old captain becomes a player) |
| `change_team_game(p_team_id, p_game_id) → void` | whole roster moves. Refused while the team has a disputed scrim, an open / booked scrim or challenge that hasn't finished, an active tournament entry, a member already on a team for that game (named in the error), or a name / tag clash. Pending invites and requests are cancelled. Past scrims stay in history; the ladder only counts a team in the game it plays now |
| `delete_team(p_team_id) → void` | refused while registered / playing in a tournament that isn't over ("Withdraw from … first"); members are told; upcoming scrims are cancelled by the `teams_before_delete` trigger |

"Swap a player" is remove + invite (`remove_team_member`, `invite_to_team`).

**Direct challenges.** `scrims.challenged_team_id` (null = a public scrim). The board never shows challenges.

| function | who | notes |
|---|---|---|
| `challenge_team(p_team_id, p_target_team_id, p_scheduled_at, p_format, p_notes) → uuid` | captain | calls `post_scrim` (same rules: 5 players, time window, 5 upcoming), then marks it for the target. Same game, not my team, captains not blocked, one open challenge per pair. Notifies the target captain (`scrim_request`) |
| `respond_challenge(p_scrim_id, p_accept) → uuid` | captain of the challenged team | accept books it like `respond_scrim_request` (group chat, lobby row, notifications; an `accepted` request row is added); decline cancels it and tells the host |
| `request_scrim` | | now refuses challenges: "This scrim is a challenge for another team" (or "accept it instead" for the challenged team) |

Deleting the challenged team cancels its open challenges (the FK is `on delete set null`, and the
trigger cancels them first so they never turn public).

On the board, every open scrim has a **Challenge [TAG]** button: one captained team in that game → a
confirm and `request_scrim`; several → the scrim page to pick; none → "You need a … team". The
board header says "N teams posted M open scrims". Challenges sent to my teams show first.

**Ladder.** `get_scrim_ladder(p_game_id, p_region default null, p_days default 30, p_limit default 50)`
returns `rank, team_id, name, tag, region, played, wins, losses, no_shows, late_cancels, points,
eligible_rank, qualified`. Points: win 3, loss 1, no-show −3, late cancel −1. Only the first 2
completed results against the same opponent count (in the window), so two teams can't farm each
other. Teams need 3+ counted scrims to be eligible; `qualified` = top 8 eligible. Order: points,
wins, played, fewer no-shows, name. `p_days` null = all time. The app's Scrims section has a
**Ladder** tab (`src/features/scrims/LadderTab.tsx`) with a Challenge button on other teams' rows
(opens Post a scrim in challenge mode: `/scrims/new?challenge=<team id>`).

**Ladder tournaments.** `tournaments.ladder_top` (null, 4, 8, 16, 32) set by
`set_tournament_ladder_top(p_tournament_id, p_top)` (organiser or moderator, while registration
is open). `register_team` then only accepts teams whose `eligible_rank <= ladder_top` on the
tournament's game (and region, if set) over the last 30 days. Teams already registered stay in.

## Country-level areas (migration 0035_scrim_areas.sql)

Inside India everyone plays on the same servers, so scrims, teams and tournaments show and compare
regions by **area**: the four India regions are one area, "India"; the rest (South Asia, Middle
East, Southeast Asia, Europe, North America, Other) are already country / continent sized. Rows keep
their detailed region. `gg_region_area(region)` (internal) groups them; `register_team` (regional
tournaments) and `get_scrim_ladder` (region filter) compare areas. The board and ladder have no
region filter; team and tournament forms pick the area from a dropdown (`SelectField`). Client
helpers: `areaLabel`, `sameArea`, `regionForArea` in `src/features/scrims/logic.ts`.

## Game servers (migration 0038_scrim_servers.sql)

Scrims are matched by **where the match is played**, not by country. Indian VALORANT teams can play
on Mumbai or Singapore with manageable ping, for example.

- `gg_game_servers(game)` (internal) lists the servers a game's scrims can use, mirrored in
  `src/features/scrims/servers.ts`:
  - VALORANT: Mumbai, Singapore, Hong Kong, Tokyo, Sydney (Riot's Asia-Pacific servers), Bahrain.
  - CS2: Mumbai, Chennai, Singapore, Dubai, Hong Kong, Tokyo, Sydney, Frankfurt.

  Riot's own list doesn't include Manila, so it's not offered. Add it to both lists if it appears
  in the in-game server picker.
- `scrims.server` is where the scrim is played (null = not set yet). `set_scrim_server(p_scrim_id,
  p_server)` is for the host captain, before the start. On a booked scrim it tells the other team
  ("SOWL changed the server to Singapore").
- `teams.servers` holds the servers the team can play on, in the captain's order (at most 8).
  `set_team_servers(p_team_id, p_servers)` is for the captain. New teams start with their area's
  usual servers (India: Mumbai + Singapore, CS2 also Chennai). `change_team_game` keeps only the
  servers the new game also has.
- The app:
  - Post a scrim / Challenge has a **Server** dropdown, defaulting to the team's first server.
  - The scrim card says "Singapore server".
  - The host can change the server on the scrim page.
  - Edit team has **Servers we can play on** (multi-select).
  - The team page says "Plays on Mumbai · Singapore".
  - The board's **Server** filter defaults to "My team's servers", which also shows scrims
    without a server yet. You can pick one server, or Any server.
- Ping hints ("Lowest ping from India", "Playable from India", "High ping from India") are words,
  not numbers, because ping depends on the city and ISP.

## Recruiting: openings, applications, "Looking for a team" (migration 0044_team_openings.sql)

**One team per game** (unchanged rule, `team_members_profile_game_key`): while a player is on a
team for a game, the app shows no Join, Apply or "List myself" for that game, only "You're on
[TAG] for VALORANT. Leave it to apply to another team." A team in another game doesn't count.
Scrims still need 5 players to post, request or accept (0014 / 0034); 0044 also stops challenges
to a team with fewer than 5 (it could never accept).

- `team_openings` – a captain's listing: role (`any`, `sub` or one of the game's roles,
  `gg_game_roles`, mirrored in `src/features/scrims/recruit.ts`), spots (1–6), mic needed, a note
  (200 characters). At most 3 open per team, never more spots than the roster has room for (7).
  It ends when its spots fill, the roster reaches 7, the team changes game, the captain closes it,
  or after 14 days. `post_team_opening`, `close_team_opening` (applicants are told),
  `bump_team_opening` (back to the top, 14 more days, once a day; also revives an expired one).
- `team_applications` – `apply_to_opening(opening, message)`: not on a team for that game, not
  blocked by the captain, the team isn't full, at most 3 open applications per game, 20 a day.
  Applying again to the same team returns the same application; a declined player can't re-apply
  for the same listing. `respond_team_application(id, accept)` (captain): accept adds the player
  (as a sub for a sub listing), counts the spot and ends a full listing (its other applicants are
  told); decline tells the player gently. `withdraw_team_application(id)`.
- `free_agents` – "Looking for a team": one post per player per game (1–3 roles, servers, mic,
  note). `post_free_agent` creates or edits it and moves it back to the top; `close_free_agent`.
  Captains reach players with the existing `invite_to_team`.
- Lists (security definer): `list_team_openings(game, role, server, limit)` (blocks both ways
  hidden, `spots_left` never above the room on the roster, `my_status` = my application to that
  team), `list_free_agents(game, role, server, limit)` (blocks, paused accounts and players
  already on a team hidden; **under-18s' posts only for their friends and other under-18s**;
  `invited` = a team I captain has invited them), `list_team_applications(team)` (captain only).
- Trigger `team_members_joined_recruiting`: joining a team by any path closes the player's post for
  that game, cancels their other applications and invites for it; a team reaching 7 ends its
  listings and tells their applicants. Trigger `teams_game_changed_recruiting` ends listings and
  applications when a team changes game.
- Notifications reuse the `team_invite` type ("Team invites and applications" in settings).
- The app:
  - Scrims → **Recruit** (per game): a card with where I stand (captain: roster + Post an opening;
    on a team: leave it first; free: List myself or my post), then **Teams recruiting** (Apply) |
    **Players looking** (Invite to my team), with a role filter.
  - Team page: **Applications** (captain: Accept / Decline), **Openings** (captain: bump, close,
    Post an opening; others: Apply), invites hide Join when you're on another team for the game,
    and friends already on a team show "On a team" instead of Invite.
  - My teams: **Your applications** with Withdraw.
  - "Your team needs at least 5 players" errors offer **Post an opening**.
- Tests: `supabase/tests/openings_test.sql` (108 checks), `src/features/scrims/__tests__/recruit.test.ts`.

## Not in Phase 1

Brackets/tournaments (Phase 2), paid entry (Phase 3: needs registration with India's Online
Gaming Authority and a lawyer/CA review), automatic result verification (needs Riot API approval).
