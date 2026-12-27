# Play Console: Data safety form answers for Vinq

Derived from the data inventory in [privacy-policy.md](privacy-policy.md), which was checked against
`supabase/migrations/0001`–`0020`, the Edge Functions and `src/`. Re-check this file whenever a migration adds a column
that stores user data, a new SDK is added, or a feature is switched on (Sentry DSN, social sign-in, AI themes, Steam).

Play's definitions used below: **collected** = sent off the device (including by SDKs); **shared** = transferred to a third
party. Transfers to **service providers** acting on our instructions (Supabase, Cloudflare, Expo/FCM, Sentry, Anthropic,
GitHub backups), **user-initiated** transfers (posting something other players see, linking Steam, opening a YouTube link)
and **legal** disclosures are **not** "sharing". So Vinq declares **no data shared**.

## Section 1: Data collection and security

| Question | Answer |
| --- | --- |
| Does your app collect or share any of the required user data types? | **Yes** |
| Is all of the user data collected by your app encrypted in transit? | **Yes** (HTTPS / WSS to Supabase or the Cloudflare relay, Expo push API, Sentry, Steam, Anthropic). Release builds block cleartext (`NSAllowsArbitraryLoads: false` on iOS; Android targets block cleartext by default) |
| Which of the following methods of account creation does your app support? | **Username and password** (email + password with a 6-digit email code) and **OAuth** (Discord, Google, Apple) — tick OAuth only if `EXPO_PUBLIC_AUTH_PROVIDERS` is set in the release build |
| Do you provide a way for users to request that their account and associated data be deleted? | **Yes** |
| Delete account URL | `https://abhiram35.github.io/Mvp/delete-account.html` (must load without signing in) |
| Do you provide a way for users to request that some or all of their data be deleted without requiring them to delete their account? | **Yes** — edit/clear profile fields, unlink Steam, delete posts, replies, lobbies, clips and comments, or email v1nqverse@gmail.com. (Deleted clips/clip comments are only hidden until account deletion; see README "Gaps". If that is not fixed, answer "Yes" only because email requests are honoured in full) |
| Has your app successfully completed an independent security review (MASA)? | **No** (optional) |
| Committed to the Play Families Policy? | **No** — Vinq is not designed for children (see the age decision in README) |

## Section 2: Data types

For each type: **Collected?** / **Shared?** / **Processed ephemerally?** / **Required or optional** / **Purposes**.
"Optional" means a user can use Vinq without providing it.

### Location
| Type | Answer |
| --- | --- |
| Approximate location | **Not collected** (the region on a profile is picked from a list; IP addresses are not used to locate users) |
| Precise location | **Not collected** |

### Personal info
| Type | Collected | Shared | Ephemeral | Required? | Purposes |
| --- | --- | --- | --- | --- | --- |
| Name (display name; name from Discord/Google/Apple sign-in) | Yes | No | No | **Required** | App functionality, Account management |
| Email address | Yes | No | No | **Required** | App functionality, Account management, Fraud prevention, security and compliance |
| User IDs (account ID, username, in-game IDs, Steam ID, sign-in provider ID) | Yes | No | No | **Required** (username, account ID); in-game/Steam IDs optional — Play needs one answer: **Required** | App functionality, Account management, Analytics (usage events are keyed by account ID), Fraud prevention, security and compliance |
| Address | No | | | | |
| Phone number | No | | | | |
| Race and ethnicity / Political or religious beliefs / Sexual orientation | No | | | | |
| Other info (region choice, languages, play style, mic, play times, bio, games and ranks; optional gender and who you duo with) | Yes | No | No | **Required** (region, languages, games are required at onboarding; gender is optional) | App functionality, Personalization |

### Financial info
All **Not collected** (no purchases, no payments).

### Health and fitness
All **Not collected**.

### Messages
| Type | Collected | Shared | Ephemeral | Required? | Purposes |
| --- | --- | --- | --- | --- | --- |
| Emails | No | | | | |
| SMS or MMS | No | | | | |
| Other in-app messages (DMs, group chats) | Yes | No | No | Optional | App functionality, Fraud prevention, security and compliance (reported messages are reviewed; abusive terms are filtered) |

### Photos and videos
| Type | Collected | Shared | Ephemeral | Required? | Purposes |
| --- | --- | --- | --- | --- | --- |
| Photos (profile picture; images attached to community posts, visible to signed-in players) | Yes | No | No | Optional | App functionality |
| Videos (clips you upload, visible to signed-in players; location metadata removed on the phone) | Yes | No | No | Optional | App functionality |
| Videos | **No** (clips are links to YouTube/Twitch/Medal; no video is uploaded) | | | | |

### Audio files, Files and docs, Calendar, Contacts
All **Not collected**.

### App activity
| Type | Collected | Shared | Ephemeral | Required? | Purposes |
| --- | --- | --- | --- | --- | --- |
| App interactions (usage events: app opened, sign-up completed, onboarding completed, theme changed, lobby created, message sent, etc.) | Yes | No | No | **Required** (no opt-out today) | Analytics |
| In-app search history | No (searches are not stored) | | | | |
| Installed apps | No | | | | |
| Other user-generated content (posts, replies, clip links/titles/captions, comments, lobbies, team/scrim/tournament text, feedback, AI theme descriptions, reports) | Yes | No | No | Optional | App functionality, Fraud prevention, security and compliance |
| Other actions (GGs, teammate ratings, friend requests, blocks, party/team membership, notification settings) | Yes | No | No | Optional | App functionality, Fraud prevention, security and compliance, Personalization |

### Web browsing
**Not collected.**

### App info and performance
| Type | Collected | Shared | Ephemeral | Required? | Purposes |
| --- | --- | --- | --- | --- | --- |
| Crash logs | Yes | No | No | **Required** | Analytics, App functionality |
| Diagnostics (app version, platform, error context) | Yes | No | No | **Required** | Analytics, App functionality |
| Other app performance data | No (Sentry tracing is off: `tracesSampleRate: 0`) | | | | |

### Device or other IDs
| Type | Collected | Shared | Ephemeral | Required? | Purposes |
| --- | --- | --- | --- | --- | --- |
| Device or other IDs (Expo/FCM push token) | Yes | No | No | Optional (only if notifications are allowed) | App functionality |

No advertising ID is used. Before submitting, confirm the release AAB's merged manifest does **not** contain
`com.google.android.gms.permission.AD_ID` (adding Firebase for push can pull it in); if it does, either remove it with a
config plugin or answer Play's separate "Advertising ID" declaration accordingly.

## Section 3: Other App content declarations (same Play Console page group)

| Declaration | Answer |
| --- | --- |
| Privacy policy | `https://abhiram35.github.io/Mvp/privacy.html` |
| Ads | **No, my app does not contain ads** |
| App access | **All or some functionality is restricted** → give reviewers a test account (email + password) that has finished onboarding, plus a note: "Sign-up needs a 6-digit email code; use this ready account." Keep it working during review |
| Content rating | see [content-rating.md](content-rating.md) |
| Target audience and content | **13–15, 16–17 and 18+** (age decision in README). Do **not** select any age under 13 (that triggers the Families policy). Answer "No" to "Could your store listing unintentionally appeal to children?" |
| News app | No |
| COVID-19 contact tracing | No |
| Data safety | this file |
| Government app | No |
| Financial features | None |
| Health | None |
