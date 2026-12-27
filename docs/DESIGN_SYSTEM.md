# Vinq design system ("Night", the clean direction)

One quiet layout for the whole app. Themes (Protocol light, Defuse dark, Ronin dark, AI custom
themes) change **only colours and fonts**, never structure or decoration.

Code: `src/theme/design.ts` (tokens), `src/components/ui/*` (primitives). Read tokens with
`useDesign()`, colours and fonts with `useTheme()`. Reference mockups: `NightClips.dc.html`,
`NightPlay.dc.html`.

## Rules

**What a built-in theme changes:** colours and fonts only. Shapes are shared: soft corners
(`radius` sm 8 / md 12 / lg 16 / pill), round avatars and dots, sentence-case headings, no cut corners
or textures. Legacy `t.radius.*` and `t.shape.*` call sites therefore look the same on every theme.

1. **Calm surfaces.** Screen background, plus ONE raised surface (`surface.raised`): cards have a
   20px radius, no border, no shadow, 16px padding (20 with `roomy`). Hairline dividers only
   between list rows. Custom themes may round their cards through their shape (clamped 12-24).
2. **Type.** Screen titles are plain sentence case, 28px bold, left aligned. No kicker labels
   above titles (`ScreenHeader` / `SectionHeader` ignore `kicker`). Body is 14-16px. Muted ink
   must keep 4.5:1.
3. **One accent.** The theme primary marks the main button, the selection underline and small dots
   (unread, ready, badges). Nothing else is loud.
4. **No decoration.** No section numbers (`/01`, `[01]`, `No.01`), accent rules or brush strokes,
   dashed HUD lines, 45 degree notches, angled hero edges, grain or textures, hexagon tab.
5. **Fewer boxes (Dec 2026 pass).** A screen has at most one card, for its main action (Play: the
   Duo card). Everything else sits on the background, split by hairlines and spacing:
   - lists and settings use `ListRow` with a plain line icon (no tile or circle behind it);
   - labels are coloured text, not pills (post type, Solved, Spoiler, "Playing");
   - several short facts go on one line of text joined by " · " (praise, match reasons),
     not one chip each; chips are only for choices you tap (filters, pickers);
   - controls that aren't used every visit hide behind an icon (Community search). Filters come
     from the content: tapping a post's type or game filters the feed, shown as "Showing X ✕".
   - no cards inside cards, no dark header bands. (Profiles are the one exception to "no hero": a
     soft cover of the player's main game art that fades fully into the background, `ProfileCover`.)
   - long profile sections open and close (`DropdownSection`): a line icon, title, one-line summary
     and a small preview while closed.
   - **Community feed posts** follow Instagram's home feed (`FeedPost`): header (avatar, name, game ·
     time, type label for questions and events), full-width photos (`PostCarousel`: swipe, dots,
     "2/3", double tap = GG) or a large title for text posts, a tournament strip with Join, the
     actions row (GG, reply, share; "Answer" on questions), the GG count, a caption, and "View all
     replies". The "On now" avatar row (`OnNowRow`) sits on top like stories.
6. **Smooth by default.** Avatars and post images use `expo-image` (cached, decoded at display
   size); uploads are shrunk first (`src/lib/images.ts`: avatars 512px, post images 1600px).
   Tabs and stacked screens use `freezeOnBlur`, so hidden screens don't re-render. Long lists set
   `initialNumToRender` / `windowSize` and `removeClippedSubviews` on Android.
7. **Targets and motion.** Interactive targets are at least 44pt. Motion respects Reduce Motion.
8. **Hindi.** Never fix a tight `lineHeight` or `letterSpacing` on text that can be Hindi: `Text`,
   `Button`, `SegmentedControl`, `ScreenHeader`, `SectionHeader` and the tab labels already apply
   `scriptTextStyle(lang, size)` from `src/lib/i18n`. For raw `RNText`, spread it last.

9. **Dialogs are themed.** Never use React Native's `Alert` directly: import `Alert` from
   `src/lib/dialog` (same `Alert.alert(title, message?, buttons?, options?)` signature). `DialogHost`
   (mounted once in `src/app/_layout.tsx`) draws it on the raised surface with the card radius:
   title, scrollable message, buttons as `Button`s (cancel = secondary, destructive = danger, the
   rest primary; stacked when there are 3+ or long labels). Tapping outside / Back presses the
   cancel button, or dismisses when `cancelable`.

10. **Game Spaces (Dec 2026).** Vinq is organised around the game you're in, not around feature tabs.
    - `SpaceProvider` (`src/features/space`) remembers the space on the phone (`gg.space.game`; All
      games = `all`). Until you pick one, Home opens on the game you play (playing now → ranked →
      first added). Home, Clips (title "CS2 clips ▾" switches to all games), Lobbies and Scrims start
      on the space's game; the home tab is named after it ("VALORANT", "CS2").
    - **Game colours:** `TintProvider` gives the active theme the game's colour as `primary`
      (`GAME_ACCENTS`, else the game's tile colour), nudged to ≥ 3:1 on the background, with black
      or white ink on it. Surfaces, fonts and shapes stay the theme's. Settings → Theme → Game colours
      turns it off. Never hard-code a game colour in a screen: read `useTheme().colors.primary`.
    - **Home** = the space: title is the game's name, the **game rail** (All · my games as pills with a
      colour dot · "+" to add games) switches spaces; the game's art sits blurred behind the header
      (`SpaceBackdrop`, the second exception to "no hero", after profiles); "Tonight in VALORANT"
      with a pulse line, then the **HUD strip**: one row split by hairlines (Duo · Lobbies · Scrims ·
      Recruit · Clips) with live counts (`usePulse`, cached a minute). No boxes.
    - Tapping a post's game switches to that game's space.

11. **Game feel (Dec 2026).** Vinq should read as a gaming app at a glance, with a few cues used
    the same way everywhere (no extra boxes):
    - **Tab bar:** the selected tab lights up like a game menu: filled icon and label in the primary
      colour, a 3px glowing bar on the bar's top edge. In a Game Space the home tab is a planet.
    - **Primary button:** on dark themes it glows softly in its own colour (`boxShadow`), never while
      pressed or disabled. Light themes stay flat. Still one primary per screen.
    - **Level:** profiles wrap the avatar in an XP ring (`LevelRing`: progress to the next level,
      from 12 o'clock) with an `LV n` chip on its bottom edge.
    - **Game names in feeds:** a small diamond and the name in the game's colour (`gameInk`, ≥ 4.5:1).
    - **Loading:** `HudLoader` (four bars bouncing like a meter); the platform spinner with Reduce Motion.
    - **News:** Vinq News posts (docs/NEWS.md) use a red dot + NEWS tag, the game-coloured news mark
      as avatar and a "Read on <source>" row.

## Tokens (`useDesign()`)

`surface.{sunken,base,raised,high}` · `radius.{card:20,button:14,control:14,sheet:24,pill}` ·
`hairline` · `primaryText` (primary nudged to read as text, 4.5:1) · `primaryTint` ·
`selected.{bg,fg}` (ink on paper, every theme) · `chip.{bg,fg}` · `track` ·
`tabBar` and `tabBarVideo` (`bg, border, active, inactive`). `spacing.gutter = 16` is the screen
side padding, the same as list rows and full-bleed bands use (`spacing.lg`), so edges line up on
every screen. `lang` is always `CLEAN_LANGUAGE`; `personality` keeps the theme's raw legacy value
and must not drive structure.

## Type scale (`fontSize`)

Use the named sizes instead of numbers, so every screen stays in step:

| Token | Size | For |
| --- | --- | --- |
| `xs` / `sm` / `md` / `lg` | 12 / 14 / 16 / 18 | captions / labels, chips / body / row titles |
| `xl` | 22 | stat numbers, secondary page titles (`ScreenHeader size="md"`) |
| `title` | 26 | page titles (`ScreenHeader`), the featured post |
| `xxl` | 28 | detail titles: a post, lobby, scrim or tournament at the top of its screen |
| `hero` | 32 | big numbers: match %, `Stat size="lg"` |
| `moment` | 44 | one-off celebrations ("DUO FOUND") |

Buttons are 48 tall (40 for `size="sm"`).

## Primitives

| primitive | what it is now |
|---|---|
| `Text` | variants `display`, `title` (28), `heading` (20), `body`, `strong`, `label`, `caption`, `kicker` |
| `ScreenHeader` | 28px bold title + optional kicker, subtitle, `right` (use `IconButton`, 44x44). `index`/`rule` ignored |
| `IconButton` | 44x44 stroke icon button, `accessibilityLabel` required, optional `badge` |
| `SectionHeader` | optional kicker, plain title, optional "See all" text button. `index`/`rule` ignored |
| `ListRow` | divided row; `highlight` = bold title + small accent dot |
| `Card` | raised surface, radius 20. `variant="hero"` = flat dark panel. `accent`/`cut`/`backdrop` ignored |
| `Button` | primary = accent fill, 52px, radius 14; `secondary`/`outline` = raised surface, one tone higher inside a `Card` (automatic through `SurfaceContext`; `onCard` forces it); `ghost`; `danger` |
| `Chip` | pill on the raised surface; selected = ink on paper, bold |
| `SegmentedControl` | default `underline` (selected = bold ink + 2px accent underline); `pill` = raised track with ink thumb. Extras: `fit` (hug labels, centred), `tone="onMedia"` (light ink, no hairline, for a switcher over video) |
| `Dot`, `Badge`, `Kicker`, `GlyphTile` (round), `Avatar` (circle), `Divider` | small pieces |
| `TextField` | 14px radius on the raised surface; 2px primary edge on focus, danger on error |

Retired, still exported so imports compile, render nothing: `Notch`, `CornerMark`, `AccentRule`,
`AngledEdge`, `PanelFrame`, `ScreenTexture`. Delete the usages when you touch a screen.

## Tab bar

`src/app/(tabs)/_layout.tsx` + `src/features/lobby/PlayTabButton.tsx`. Four plain tabs
(Community, Clips, Play, Me): 24px icon, 12px label, selected = filled icon + bold label in the
primary colour with a glowing top bar (rule 11), unselected = muted stroke icon. The bar is a normal bar (screens end where it starts; no bottom padding needed), theme
background, hairline top border. Play shows the party-invite count as a badge; test IDs
(`tab-index`, `tab-play`, `tab-community`, `tab-profile`) and the "Play: find a duo" label are
kept for e2e.

**Dark bar over video.** Routes listed in `VIDEO_BAR_ROUTES` (`PlayTabButton.tsx`, default
`['index']` = Clips) get a solid dark bar (`#0B0C0D`, or the theme bg darkened when the theme is
dark) with no border and light ink. To change which tab gets it, edit that array. Inside a screen,
read the tokens with `useDesign().tabBarVideo`.
