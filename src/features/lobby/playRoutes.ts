// Route map for the Play hub (pure, tested in __tests__/playRoutes.test.ts).
//
// The tab bar has four tabs: Clips, Play, Community, Me. Play merges the old Lobby and PLAY
// (duo finder) tabs. The old tab files stay as hidden redirect routes so deep links,
// notifications and Maestro keep working.

export const PLAY_SECTIONS = ['lobby', 'duo', 'compete'] as const;
export type PlaySection = (typeof PLAY_SECTIONS)[number];

/** What a bare /play opens: the duo finder (what the old PLAY tab did). */
export const DEFAULT_PLAY_SECTION: PlaySection = 'duo';

/** Words other links may use for a section. */
const ALIASES: Record<string, PlaySection> = {
  lobby: 'lobby',
  party: 'lobby',
  duo: 'duo',
  squad: 'duo',
  compete: 'compete',
  scrims: 'compete',
  scrim: 'compete',
  cups: 'compete',
  tournaments: 'compete',
  lfg: 'compete',
};

/** Reads the `section` query param (string | string[] | undefined) into a section. */
export function parsePlaySection(raw: unknown): PlaySection {
  const v = Array.isArray(raw) ? raw[0] : raw;
  if (typeof v !== 'string') return DEFAULT_PLAY_SECTION;
  return ALIASES[v.toLowerCase()] ?? DEFAULT_PLAY_SECTION;
}

/** What the Play tab is showing: the card hub (bare /play) or one of the sections. */
export type PlayView = 'hub' | PlaySection;

/**
 * Reads `section` for the hub: a bare /play (or an unknown word) opens the hub, a known section
 * or alias opens that section. parsePlaySection keeps its "default to duo" behaviour for old callers.
 */
export function parsePlayView(raw: unknown): PlayView {
  const v = Array.isArray(raw) ? raw[0] : raw;
  if (typeof v !== 'string') return 'hub';
  return ALIASES[v.toLowerCase()] ?? 'hub';
}

export const playHref = (section: PlaySection) => `/play?section=${section}` as const;

/** Old tab route files and where they now go. Each one is a `<Redirect>` in src/app/(tabs). */
export const LEGACY_TAB_REDIRECTS = {
  lobby: playHref('lobby'),
  squad: playHref('duo'),
  duo: playHref('duo'),
  // Community became the home tab ("/") on 26 Dec 2026.
  community: '/',
} as const;

/** Routes that still exist as stack screens (not part of the tab bar) and are opened from Play. */
export const PLAY_STACK_ROUTES = ['/scrims', '/lfg', '/teams'] as const;

/** Tab route names in tab-bar order, with their e2e testIDs ("tab-<name>"). `index` is Community (home). */
export const TAB_ORDER = ['index', 'clips', 'play', 'profile'] as const;
export const tabTestId = (name: (typeof TAB_ORDER)[number]) => `tab-${name}` as const;
