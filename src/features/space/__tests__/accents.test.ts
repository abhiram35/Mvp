import { contrast, THEMES, tintedTheme, tintTheme } from '../../../theme';
import { gameAccent, gameInk } from '../accents';

describe('game accents', () => {
  it('known games use their colour, All games keeps the theme', () => {
    expect(gameAccent('valorant')).toBe('#FF4655');
    expect(gameAccent(null)).toBeNull();
    expect(gameAccent('other')).toBeNull();
  });
  it('unknown games still get a stable colour', () => {
    const a = gameAccent('007_first_light');
    expect(a).toMatch(/^#[0-9A-Fa-f]{6}$/);
    expect(gameAccent('007_first_light')).toBe(a);
  });
});

describe('tinting a theme', () => {
  const games = ['valorant', 'cs2', 'bgmi', 'codm', 'fortnite', 'minecraft', 'genshin_impact', 'some_new_game'];
  for (const theme of Object.values(THEMES)) {
    it(`${theme.name}: every game colour stays readable`, () => {
      for (const g of games) {
        const t = tintTheme(theme, gameAccent(g) as string);
        expect(contrast(t.colors.primary, t.colors.bg)).toBeGreaterThanOrEqual(3);
        expect(contrast(t.colors.onPrimary, t.colors.primary)).toBeGreaterThanOrEqual(4.5);
        expect(t.colors.bg).toBe(theme.colors.bg);
        expect(t.fonts).toBe(theme.fonts);
      }
    });
  }
  it('labels keep the theme’s own colour where the game’s colour can carry it', () => {
    // White on Arena and Sakura (the red is deepened a little), dark on Strike.
    for (const id of ['arena', 'sakura'] as const) {
      const t = tintTheme(THEMES[id], '#FF4655');
      expect(t.colors.onPrimary).toBe('#FFFFFF');
      expect(contrast('#FFFFFF', t.colors.primary)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(t.colors.primary, '#FF4655')).toBeLessThan(1.5); // still that red
    }
    expect(tintTheme(THEMES.strike, '#FF4655').colors).toMatchObject({ primary: '#FF4655', onPrimary: '#0D0D0D' });
    // Yellow always takes a dark label: white would turn it brown.
    for (const t of Object.values(THEMES)) expect(tintTheme(t, '#F5B700').colors.onPrimary).toBe('#0D0D0D');
  });
  it('the light at the top is the game’s colour, softened on light themes', () => {
    expect(tintTheme(THEMES.arena, '#FF4655').look.glow[0]).toBe('#FF4655');
    expect(contrast(tintTheme(THEMES.sakura, '#FF4655').look.glow[0], '#FFFFFF')).toBeLessThan(2.2);
  });
  it('returns the same object for the same theme and colour (style caches keep working)', () => {
    const base = THEMES.defuse;
    expect(tintedTheme(base, '#FF4655')).toBe(tintedTheme(base, '#FF4655'));
    expect(tintedTheme(base, null)).toBe(base);
  });
});

describe('gameInk', () => {
  it('reads as text (4.5:1) on every built-in theme, and falls back for General', () => {
    for (const t of Object.values(THEMES)) {
      for (const id of ['valorant', 'cs2', 'bgmi', 'minecraft']) {
        const ink = gameInk(t, id, 'fallback');
        expect(contrast(ink, t.colors.bg)).toBeGreaterThanOrEqual(4.5);
        expect(contrast(ink, t.colors.surface)).toBeGreaterThanOrEqual(4.5);
        expect(gameInk(t, id, 'fallback')).toBe(ink); // cached
      }
      expect(gameInk(t, null, 'fallback')).toBe('fallback');
      expect(gameInk(t, 'other', 'fallback')).toBe('fallback');
    }
  });
});
