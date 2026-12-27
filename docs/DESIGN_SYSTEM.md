# Vinq design system

Vinq should look like a game, not like a settings page: colour, light, movement and things to earn,
on top of one steady layout. Every screen has the same structure in every theme; a theme changes the
**colours, the fonts and the look** (corners, capitals, gradients, light, and which scene moves).

Code: `src/theme/themes.ts` (themes), `src/theme/design.ts` (tokens), `src/components/ui/*`
(primitives), `src/components/fx/*` (moving effects), `src/features/arcade/*` (ranks, badges, mode
tiles, GG burst). Read tokens with `useDesign()`, colours and fonts with `useTheme()`.

## Themes and their look

| Theme | Feel | Scene |
| --- | --- | --- |
| **Arena** (default) | esports night: near-black violet, neon violet into pink, Chakra Petch | `neon`: a glowing sign, light running along edges |
| **Strike** | tactical shooter: midnight navy, signal red into orange, slanted buttons, Anton + Barlow | `tracers`: a rifle that fires, rounds crossing the screen |
| **Sakura** | simple anime: clear sky, soft pink, round type, flat pastel tiles | `blossom`: a branch that flowers, drifting petals |
| Protocol, Defuse | the older light and dark themes | `tracers` |
| Ronin | ink and vermilion | `slash`: a blade stroke |

Each theme has a `look` (`ThemeLook`), read through `useDesign().look`:

`card` / `button` (corner radius) · `uppercase` + `tracking` (capitals on titles and buttons) ·
`second` (the gradient partner of `primary`; the same colour = flat) · `glow` (the two lights at the
top of every screen) · `skew` (slant of the main buttons, degrees) · `tiles` (`bold` = saturated
gradients, `soft` = pastels) · `fx` (the scene). AI custom themes get one from `specLook`.

**The first start after a redesign** shows the default theme once on every phone, whatever built-in
theme was saved (`src/theme/start.ts`); a theme the player made is kept, and later choices stay. For
the next big redesign, change `LOOK` there.

## Rules

1. **Light, then surfaces.** Two soft lights sit behind the top of every screen (`StageLights`); the
   navigation header uses the same picture (`HeaderStage`), so there is no seam. Art behind the top of
   a screen (a game's art on Home, a profile's cover) goes in `Screen backdrop`: it starts behind the
   status bar, lies under the lights and scrolls away with the content. Cards are the raised
   surface with a 1px edge (`edge`) and the look's radius. No cards inside cards.
2. **Type.** Titles use the theme's heading font; numbers and names the display font. Capitals come
   only from `look.uppercase`, never from a string. **Text a player wrote is never changed**: names,
   post titles, team names and dialog titles use `<Text asTyped>`.
3. **One main action.** The primary button is the gradient (`fill`), glowing on dark themes. One per
   screen. Secondary buttons are the raised surface with an edge.
4. **Colour has a job.** Primary = act / selected. Each mode has its own fixed colour everywhere
   (`MODE_COLORS`: duo pink, lobbies teal, scrims orange, cups gold, teams violet, clips green),
   painted by `paintTile`, which keeps labels at ≥ 4.5:1 on every theme.
5. **Fewer words, more state.** Rows with a line icon for lists and settings (`ListRow`); short facts
   on one line joined by " · "; chips only for choices you tap; filters come from the content.
   - long profile sections open and close (`DropdownSection`).
   - **Community feed posts** (`FeedPost`) follow Instagram's home feed, on a card with a lit top edge:
     header (avatar, name, game · time, type label), full-width photos (`PostCarousel`: swipe, dots,
     "2/3", double tap = GG) or a large title for text posts, a tournament strip with Join, the
     actions row (GG, reply, share; "Answer" on questions), the GG count, a caption, and "View all
     replies". The "On now" avatar row (`OnNowRow`) sits on top like stories.
6. **Smooth by default.** Avatars and post images use `expo-image` (cached, decoded at display
   size); uploads are shrunk first (`src/lib/images.ts`: avatars 512px, post images 1600px).
   Tabs and stacked screens use `freezeOnBlur`, so hidden screens don't re-render. Long lists set
   `initialNumToRender` / `windowSize` and `removeClippedSubviews` on Android.
7. **Targets and motion.** Interactive targets are at least 44pt. Motion respects Reduce Motion.
   **Small phones and large text:** a screen must hold at 360 wide with the phone's text at 1.3×. Words
   never break in the middle: titles of one word and short button labels shrink on one line
   (`adjustsFontSizeToFit`), labels in fixed tiles stop growing (`maxFontSizeMultiplier`), and tabs
   that hug their labels scroll sideways.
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
      (`GAME_ACCENTS`, else the game's tile colour), nudged to ≥ 3:1 on the background, and the first
      light and the gradient follow it. The label keeps the theme's own colour where the game's can
      carry it (`fillAndLabel`: VALORANT red is deepened a little for white labels on Arena); yellow,
      lime and orange take a dark label. Surfaces, fonts and shapes stay the theme's. Settings → Theme → Game colours
      turns it off. Never hard-code a game colour in a screen: read `useTheme().colors.primary`.
    - **Home** = the space: title is the game's name, the **game rail** (All · my games as pills with a
      colour dot · "+" to add games) switches spaces; on dark themes the game's art sits blurred
      behind the header (`SpaceBackdrop`; light themes show only the lights); "Tonight in VALORANT"
      with a pulse line and the theme's emblem, then the **quick-play bar** (`HudStrip`): five small
      tiles (Duo · Lobbies · Scrims · Recruit · Clips) with live counts (`usePulse`, cached a minute).
    - Tapping a post's game switches to that game's space.

11. **Game feel.** The cues that make it a game, used the same way everywhere:
    - **Play** is a game menu: a large Duo tile with the theme's scene, then the modes in a 2×2 grid
      (`ModeTile`) with live counts.
    - **Player card** (`ProfileHeader`): XP ring round the avatar (`LevelRing`) with an `LV n` chip,
      rank emblem (`RankBadge`, coloured by tier from the rank the player set), XP bar in four steps
      (`XpBar`), stat tiles, badges (`achievements.ts`: earned from real numbers, never bought; tap
      one to see how it is earned).
    - **GG** gives a burst from the theme's scene (`GgBurst`) and a light haptic tap.
    - **Tab bar:** the selected tab is a filled pill that springs in; light runs along the top edge.
      The navigator marks the selected tab with `aria-selected` (see `isTabSelected`).
    - **Game names in feeds:** a small diamond and the name in the game's colour (`gameInk`, ≥ 4.5:1).
    - **Loading:** `HudLoader` (four bars bouncing like a meter); the platform spinner with Reduce Motion.
    - **News:** Vinq News posts (docs/NEWS.md) use a red dot + NEWS tag, the game-coloured news mark
      as avatar and a "Read on <source>" row.

## Moving effects (`src/components/fx`)

| Piece | Where | What moves |
| --- | --- | --- |
| `AmbientFx` | main tabs, once per visit or rarely repeating (`Screen fx`) | a band of light, crossing fire, falling petals or a long slash |
| `HeroScene` + `RunningEdge` | the Duo tile | the neon sign, the rifle's burst, the flowering branch, the blade |
| `ThemeEmblem` | beside "Tonight on Vinq" | the same scene, small |
| `TabBarFx` | the tab bar's top edge | a light, a round or a petal running along it |
| `GgBurst` | GG button and double tap | sparks, hit marker, petals or a slash |

Rules for a new effect:

- only `transform` and `opacity`, on the native driver, one looping clock per effect (`useFxClock`);
  it stops when the screen loses focus and starts again on return;
- it never covers text for longer than a pass, takes no touches and is hidden from screen readers;
- it is off with the phone's Reduce Motion and with Settings → Theme → Animated effects (`useFxOn`);
  the still picture must look finished on its own;
- drawings are our own simple shapes (`art.tsx`): no real weapon, logo or character from any game.

## Tokens (`useDesign()`)

`look` · `surface.{sunken,base,raised,high}` · `edge` (1px card, input and secondary button outline) ·
`fill` (`[primary, second]`, the gradient of main buttons) · `radius.{card,button,control,sheet,pill}`
(from the look) · `hairline` · `primaryText` (primary nudged to read as text, 4.5:1: use this, not
`primary`, for coloured text) · `primaryTint` · `selected.{bg,fg}` (the primary where its label reads) · `chip.{bg,fg}` · `track` ·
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
| `Text` | variants `display`, `title` (28), `heading` (20), `body`, `strong`, `label`, `caption`, `kicker`; `asTyped` keeps the player's own capitals |
| `ScreenHeader` | 28px bold title + optional kicker, subtitle, `right` (use `IconButton`, 44x44). `index`/`rule` ignored |
| `IconButton` | 44x44 stroke icon button, `accessibilityLabel` required, optional `badge` |
| `SectionHeader` | optional kicker, plain title, optional "See all" text button. `index`/`rule` ignored |
| `ListRow` | divided row; `highlight` = bold title + small accent dot |
| `Card` | raised surface, the look's radius, 1px edge. `variant="hero"` = flat dark panel. `accent`/`cut`/`backdrop` ignored |
| `Button` | primary = the gradient fill with a glow (dark themes) and the look's slant; `secondary`/`outline` = raised surface with an edge, one tone higher inside a `Card` (automatic through `SurfaceContext`; `onCard` forces it); `ghost`; `danger` |
| `Chip` | pill on the raised surface; selected = the primary (ink on paper where its label wouldn't read), bold |
| `SegmentedControl` | default `underline` (selected = bold ink + 2px accent underline); `pill` = raised track with ink thumb. Extras: `fit` (hug labels, centred), `tone="onMedia"` (light ink, no hairline, for a switcher over video) |
| `Dot`, `Badge`, `Kicker`, `GlyphTile` (round), `Avatar` (circle), `Divider` | small pieces |
| `TextField` | raised surface with a thin edge; a primary ring on focus, danger on error |
| `Toggle` | the on / off switch: white knob on every theme. Use it instead of React Native's `Switch` |
| `Screen fx` | adds the theme's moving layer (`AmbientFx`) to a main screen |

Retired, still exported so imports compile, render nothing: `Notch`, `CornerMark`, `AccentRule`,
`AngledEdge`, `PanelFrame`, `ScreenTexture`. Delete the usages when you touch a screen.

## Tab bar

`src/app/(tabs)/_layout.tsx` + `src/features/lobby/PlayTabButton.tsx`. Four plain tabs
(Community, Clips, Play, Me): 24px icon, 12px label, selected = filled icon on a pill in the button
gradient + bold label (rule 11), unselected = muted stroke icon. The bar is a normal bar (screens end where it starts; no bottom padding needed), theme
background, hairline top border. Play shows the party-invite count as a badge; test IDs
(`tab-index`, `tab-play`, `tab-community`, `tab-profile`) and the "Play: find a duo" label are
kept for e2e.

**Dark bar over video.** Routes listed in `VIDEO_BAR_ROUTES` (`PlayTabButton.tsx`, default
`['index']` = Clips) get a solid dark bar (`#0B0C0D`, or the theme bg darkened when the theme is
dark) with no border and light ink. To change which tab gets it, edit that array. Inside a screen,
read the tokens with `useDesign().tabBarVideo`.

## Checking a change on a real Android

`.github/workflows/android-screens.yml` builds the app against a small sample server
(`tools/screens/mock_server.py`: made-up players and posts, no real data), opens it in an Android
emulator, walks through the main screens (`tools/screens/drive.py`) and saves pictures and short
clips. Start it from the Actions tab ("Android screens"), or push a branch named `screens/<anything>`.
The pictures land on the branch `ci-screens` and as a download on the run.
