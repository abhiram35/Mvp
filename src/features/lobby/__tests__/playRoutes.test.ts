import { parseInternalRoute } from '../../../lib/links';
import { parseNotificationRoute } from '../../notifications/routes';
import { DEFAULT_PLAY_SECTION, LEGACY_TAB_REDIRECTS, PLAY_SECTIONS, PLAY_STACK_ROUTES, parsePlaySection, parsePlayView, playHref, TAB_ORDER, tabTestId } from '../playRoutes';

jest.mock('../../../lib/supabase', () => ({ supabase: {} }));

// jest's require.resolve finds a module's file without loading it.
const resolve = (id: string) => (require as unknown as { resolve: (id: string) => string }).resolve(id);

jest.mock('expo-router', () => ({ router: { push: jest.fn() }, Redirect: 'Redirect' }));

describe('parsePlaySection', () => {
  it('accepts the sections and common aliases', () => {
    expect(parsePlaySection('lobby')).toBe('lobby');
    expect(parsePlaySection('duo')).toBe('duo');
    expect(parsePlaySection('compete')).toBe('compete');
    expect(parsePlaySection('Scrims')).toBe('compete');
    expect(parsePlaySection('tournaments')).toBe('compete');
    expect(parsePlaySection('party')).toBe('lobby');
    expect(parsePlaySection(['duo', 'lobby'])).toBe('duo');
  });

  it('falls back to the duo finder', () => {
    expect(DEFAULT_PLAY_SECTION).toBe('duo');
    expect(parsePlaySection(undefined)).toBe('duo');
    expect(parsePlaySection('nope')).toBe('duo');
    expect(parsePlaySection(42)).toBe('duo');
  });

  it('builds hrefs that parse back', () => {
    for (const s of PLAY_SECTIONS) {
      const href = playHref(s);
      expect(href).toBe(`/play?section=${s}`);
      expect(parsePlaySection(new URL(href, 'https://x.test').searchParams.get('section'))).toBe(s);
    }
  });
});

describe('parsePlayView', () => {
  it('opens the hub for a bare /play and for unknown words', () => {
    expect(parsePlayView(undefined)).toBe('hub');
    expect(parsePlayView('')).toBe('hub');
    expect(parsePlayView('nope')).toBe('hub');
    expect(parsePlayView(42)).toBe('hub');
  });

  it('opens the right section for every section and alias', () => {
    expect(parsePlayView('duo')).toBe('duo');
    expect(parsePlayView('squad')).toBe('duo');
    expect(parsePlayView('lobby')).toBe('lobby');
    expect(parsePlayView('Party')).toBe('lobby');
    for (const alias of ['compete', 'scrims', 'scrim', 'cups', 'tournaments', 'lfg']) expect(parsePlayView(alias)).toBe('compete');
    expect(parsePlayView(['lobby', 'duo'])).toBe('lobby');
  });

  it('round-trips every playHref', () => {
    for (const s of PLAY_SECTIONS) expect(parsePlayView(new URL(playHref(s), 'https://x.test').searchParams.get('section'))).toBe(s);
  });
});

describe('legacy tab redirects', () => {
  it('maps the old tab paths into the Play hub, and /community to the home tab', () => {
    expect(LEGACY_TAB_REDIRECTS).toEqual({ lobby: '/play?section=lobby', squad: '/play?section=duo', duo: '/play?section=duo', community: '/' });
  });

  it.each(Object.entries(LEGACY_TAB_REDIRECTS))('src/app/(tabs)/%s.tsx redirects to %s', (name, href) => {
    // The route file's default export is a component that just renders <Redirect href=…>.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const Component = require(`../../../app/(tabs)/${name}`).default as () => { props: { href: string } };
    expect(Component().props.href).toBe(href);
  });
});

describe('route files', () => {
  it('has a file for every tab and every legacy redirect', () => {
    for (const name of [...TAB_ORDER, ...Object.keys(LEGACY_TAB_REDIRECTS)]) {
      expect(() => resolve(`../../../app/(tabs)/${name}`)).not.toThrow();
    }
  });

  it('has exactly four tabs in the bar, with e2e testIDs tab-<name>', () => {
    expect(TAB_ORDER).toEqual(['index', 'clips', 'play', 'profile']);
    expect(TAB_ORDER.map(tabTestId)).toEqual(['tab-index', 'tab-clips', 'tab-play', 'tab-profile']);
  });

  it('keeps every stack screen that Play opens', () => {
    for (const route of PLAY_STACK_ROUTES) {
      expect(() => resolve(`../../../app${route}/index`)).not.toThrow();
    }
  });
});

describe('deep links and notifications still resolve', () => {
  it('accepts the old tab paths (they redirect)', () => {
    for (const p of ['/', '/clips', '/lobby', '/squad', '/community', '/profile', '/scrims', '/lfg', '/teams']) {
      expect(parseInternalRoute(p)).toBe(p);
    }
  });

  it('keeps the party_invite notification route working via /lobby', () => {
    const route = parseNotificationRoute({ pathname: '/lobby' });
    expect(route).toEqual({ pathname: '/lobby' });
    expect(() => resolve('../../../app/(tabs)/lobby')).not.toThrow();
  });
});
