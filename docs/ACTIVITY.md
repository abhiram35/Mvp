# Activity, Me and Settings (Dec 2026)

How the app's "what happened" and "me" screens are organised, Instagram-style.

## Where things live
| what | where |
|---|---|
| **Activity** (notifications + GGs) | heart icon in the Community top bar (badge = unread notifications + GG groups since the last visit) → `/notifications` |
| Messages | paper-plane icon in the Community and Clips top bars → `/chats` |
| Friends, Find players, requests | Me → "Friends" button / the friend count → `/friends` (`?tab=requests` when there are new ones) |
| My teams | Scrims → My teams |
| **Settings** | Me → gear → `/settings` (only settings) |

## Activity screen (`src/app/notifications.tsx`)
- Filters: All · Requests · GGs · Comments (`ACTIVITY_FILTERS` in `src/features/activity/logic.ts`).
- **Friend requests** pinned on top (up to 3, Confirm / Delete inline, "See all").
- Rows grouped **New** (unread) / **Today** / **This week** / **Earlier**. Notification rows show
  the actor's avatar (`data.actor_id`) with a small type badge; GG rows show the likers and the
  clip / post thumbnail.
- Leaving the screen marks every notification read and GGs seen.

## GGs (`0037_activity_ggs.sql`)
`get_activity_ggs(p_days default 30, p_limit default 30)` groups GGs that other players gave my
clips and posts: `kind, item_id, title, platform, video_id, thumb, gg_count, last_at, likers` (up to
3, newest first). Blocked players and my own GGs are left out. It reads the GG tables directly, so
no new notification type is needed (the notifications type rule needs a confirmation to change).
"Seen" for GGs is stored on the device (`gg.activitySeen.v1.<uid>`); notifications keep their
server read state.

## Settings (`src/app/settings/index.tsx`)
Account & preferences (Edit profile, Notifications, Theme) · Privacy & safety (Safety & content,
Blocked players, Moderation for moderators) · Help & feedback (Send feedback, Discord, Community
guidelines) · Legal (Terms, Privacy) · Sign out · Delete account.

## Follows
New followers arrive as `follow` notifications (0040, `docs/CREATOR.md`): shown under All, tap opens their profile.

## Not yet
Push notifications for GGs ("kira GG'd your clip") need new notification types, which means
changing the `notifications_type_check` rule (a confirmation from a computer). Until then GGs
are in-app only.
