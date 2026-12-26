# Google Play store listing: Vinq

Copy-paste ready. Every claim below matches what the app does today; do not add numbers (players, ratings, "#1") that you
cannot prove. Play rejects listings with unverifiable claims, emoji spam, ALL CAPS or keyword lists.

## Basics

| Field | Value |
| --- | --- |
| App name (≤ 30) | **Vinq: Find Your Squad** (21 characters) — or just **Vinq** |
| Package | `com.abhiram35.vinq` |
| Default language | English (United States) or English (India) — [CHOOSE]. Add a Hindi listing later (the app has Hindi tab labels) |
| App or game | App |
| Category | **Social** |
| Tags (pick up to 5 in Play Console from Google's list) | Social networking, Gaming community / Gaming, Chat, Video sharing, Esports — choose the closest matches offered |
| Free or paid | Free (you cannot change a free app to paid later) |
| Contains ads | **No** |
| In-app purchases | **No** |
| Contact email (public, required) | v1nqverse@gmail.com |
| Website (optional) | https://abhiram35.github.io/Mvp (the hosted `site/` folder) |
| Phone (optional) | leave empty |
| Privacy policy URL | https://abhiram35.github.io/Mvp/privacy.html |
| Account deletion URL (Data safety) | https://abhiram35.github.io/Mvp/delete-account.html |

## Short description (≤ 80 characters)

Recommended (76 characters):

> Find teammates, share clips and chat in a gaming community without toxicity.

Alternatives:

- `Find your squad, share clips and play with gamers who keep it chill.` (68)
- `Team up, share clips, run scrims. A gaming community without the toxicity.` (74)

## Full description (≤ 4000 characters)

```
Vinq is a social app for gamers. Find people who play the same games, at the same times, in the same language — then squad up, share your best clips and talk games without the toxicity.

FIND YOUR SQUAD
• Build a player card with your games, rank, role, region, languages, play style and whether you use a mic.
• Host or join lobbies (LFG) for the game you want to play right now.
• Duo up and party with friends, with ready checks and an optional Discord voice link.
• Add friends and keep in-game IDs visible only to friends and squad-mates.

SHARE CLIPS
• Post your best plays as links from YouTube, Twitch or Medal.
• Browse clips by game, give GGs and comment.
• Clips that are taken down on their platform disappear from Vinq automatically.

COMMUNITY AND BLOGS
• Write posts, ask questions, share guides and tips, and mark spoilers.
• Mark the reply that solved your question.

SCRIMS AND TOURNAMENTS
• Create a team, find scrims against teams at your level and report results.
• Join free community tournaments run by approved organisers.

A COMMUNITY WITHOUT TOXICITY
• Rate teammates after a game: good comms, chill, clutch, shotcaller — or flag toxic behaviour privately to moderators.
• Slurs, hate and threats are blocked before they are posted; a language filter hides milder swearing.
• Report any profile, message, post, clip or comment, and block anyone with one tap.
• Human moderators review reports.

MAKE IT YOURS
• Pick from built-in themes, or describe a look and let AI generate a custom theme.
• Link your Steam account to show your verified games (optional).
• Control notifications: mute types and set quiet hours.

PRIVATE BY DESIGN
• No ads. We don't sell your data.
• No location tracking and no contacts access.
• Delete your account any time, right in the app.

Vinq is made by an independent developer in India. Join the community Discord for feedback and announcements: https://discord.gg/sQa6fnPhw

Vinq is not affiliated with any game publisher, Steam, Discord, YouTube, Twitch or Medal.
```

(About 2,010 characters.) Before pasting, remove any line about a feature that is switched off in the release build — for
example the AI theme line if `generate-theme` is not deployed, the Steam line if `steam-link` is not deployed, and the
Discord/Google sign-in lines if `EXPO_PUBLIC_AUTH_PROVIDERS` is empty.

## Graphics

| Asset | Spec (Play) | Notes |
| --- | --- | --- |
| App icon | 512 × 512 PNG, 32-bit, ≤ 1 MB | Export from `assets/icon.png` source at 512 px; no badges or text like "NEW" |
| Feature graphic | 1024 × 500 JPG or 24-bit PNG (no transparency) | See brief below |
| Phone screenshots | 2–8, PNG/JPEG, 16:9 or 9:16, each side 320–3840 px | Use 1080 × 1920 (or 1080 × 2400) portrait. At least 4 recommended |

### Screenshot shot-list (portrait, real app, real-looking but invented test accounts — never real players' data)

| # | Screen (route) | What to show | Caption (big text above the phone) |
| --- | --- | --- | --- |
| 1 | **Play** tab (`/(tabs)/play`) | "Start here" actions and open lobbies for a popular game | **Find your squad in minutes** |
| 2 | Player card: **Me** tab or `/user/[id]` | Games with ranks, languages, mic, play times, positive rating tags | **Your player card, your games** |
| 3 | **Clips** tab (`/(tabs)/index`) | Feed with YouTube / Twitch thumbnails, GG counts | **Share your best clips** |
| 4 | Lobby / LFG detail (`/lfg/[id]`) or Duo | Slots, mic required, join requests | **Squad up for the game you want** |
| 5 | **Community** tab (`/(tabs)/community`) | Posts with a solved question and a guide | **Ask, share guides, talk games** |
| 6 | Report sheet (`/report`) next to the rating tags | Report reasons + rating chips | **Toxic? Report and block in one tap** |
| 7 | Scrims / tournament page (`/scrims` or `/tournaments/[id]`) | Bracket or scrim list | **Scrims and free tournaments** |
| 8 | Theme picker (`/settings/theme`) | Several themes, AI theme card | **Make Vinq look like you** |

Rules: no misleading content, no device frames that look like another brand's phone, no publisher logos or official game art
you do not have rights to (use game names in text only), no real users' names or pictures without permission. Keep
caption text short and readable on a phone.

### Feature graphic brief (1024 × 500)

- **Message:** "Find your squad. Share your clips." with the Vinq wordmark.
- **Layout:** wordmark and line on the left third; on the right, one or two phone screens (Clips feed and a player card)
  slightly tilted. Keep important content away from the edges (Play may crop or overlay a play button if you add a
  promo video).
- **Look:** Vinq's palette (the icon's red `#D63A2F` and the light `#EEE9E0` / dark `#111A22` backgrounds from
  `app.json`); high contrast; no small text.
- **Do not use:** game publisher logos, character art or screenshots of games you do not own the rights to; "No.1",
  "Best", rankings or award claims; prices or "free prize" claims.

## Promo video (optional)

A 30–60 s YouTube video (public or unlisted, no ads, not age-restricted): open app → player card → join a lobby → clip feed →
report/block → "Find your squad on Vinq".
