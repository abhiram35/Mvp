# Creator v1 — follows, clip views, creator stats

Migration `supabase/migrations/0040_creator.sql`, tests `supabase/tests/creator_test.sql`.
App: `src/features/creator/`, screens `src/app/creator/index.tsx` (stats) and
`src/app/creator/followers.tsx` (followers / following).

## Follows
- One-way and separate from friends (friends stay two-way: they unlock DMs for friends-only
  players, squads and the friend list).
- `follows (follower_id, followee_id, created_at)`. Players read only rows they're in; writes only
  through the RPCs below.
- `follow_profile(id)` / `unfollow_profile(id)` → follow summary. `remove_follower(id)` stops
  someone following you (they aren't told). `list_follows('followers' | 'following', limit,
  before)` → my own lists, newest first, with `mutual`.
- `get_follow_summary(id)` → `{followers, following, hidden, i_follow, follows_me, can_follow}`.
- Safety: blocking ends follows both ways; a blocked pair can't follow; **players under 18 can only
  be followed by their friends** (`not_allowed_for_teens`). Rate limit: 60 follows an hour.
- `profiles.hide_follower_count` (`set_hide_follower_count(bool)`): others get `followers: null`
  and the profile shows no Followers number. You always see your own.
- Notification type `follow` ("X started following you", opens their profile), at most one per
  follower per week, mutable under Settings → Notifications → Friends & followers.
  **Later migrations that rewrite the notifications type rule must keep `follow`.**

## Clip views
- The app calls `record_clip_view(clip)` after a clip has been on screen for 3 seconds (feed and
  single clip; not your own; once per app session).
- The server counts one view per player per clip per UTC day (`clip_views`), never the author's own
  or a blocked player's, and at most 1000 counted views per player per day. Day rows older than 120
  days are tidied up now and then.
- **Views are private to the creator (0042).** Running totals live in `clip_view_totals`, readable
  only by the clip's author (RLS); `clips.view_count` stays 0 and is no longer written. Your own
  clips show "1.2k views" on their page and on your profile grid; everyone else sees GGs.

## Creator stats (`get_creator_stats(p_days)`, 7 / 30 / 90)
My clips, views, GGs, comments and shares (sent in chats by others) in total and for the period,
followers and new followers, views per day (oldest first), and my top 3 clips by views in the
period (ties by total views). Blocked players' activity is left out of the period numbers.

Where it shows: **Me** → a "Creator stats · Only you" card (this week's views, GGs and new
followers with a small chart) that opens the full screen; it never appears on anyone else's profile
and the RPC only ever returns your own numbers. Other players' profiles show Followers and a
**Follow / Follow back / Following** button next to Add friend.

## Profile layout
Cover (the main game's art, faded into the background) → header (no play style / mic / languages /
play times: those only power duo matching and its "why you match" reasons) → Creator stats card (own only) →
**Clips** grid (3 columns, first 6, "Show all") → dropdowns: **Games** (art stack preview),
**Steam** (account avatar + game count), **Statistics** (Counter-Strike K/D and headshots from
Steam). Components: `ProfileCover`, `ProfileSections`, `DropdownSection`, `ProfileClipsGrid`.

## Kept low-key on purpose
No creator leaderboard and no follower ranking (clout-chasing breeds toxicity); counts can be
hidden. Later, once there's traffic: per-clip charts, where views come from, a Following feed,
creator badges.
