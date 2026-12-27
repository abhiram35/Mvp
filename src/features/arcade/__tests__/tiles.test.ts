import { contrast, THEME_ORDER, THEMES, tintedTheme } from '../../../theme';
import { GAME_ACCENTS } from '../../space/accents';
import { MODE_COLORS } from '../modes';
import { paintTile, type TilePaint } from '../tiles';

/** Small text sits on the lower half of a tile, the big title from about the middle down. */
const lower = (p: TilePaint) => p.to;
const solid = (css: string) => (css.startsWith('rgba(255,255,255') ? '#FFFFFF' : css);

describe('paintTile', () => {
  it.each(THEME_ORDER)('%s: every mode tile is readable', (id) => {
    const t = THEMES[id];
    for (const color of Object.values(MODE_COLORS)) {
      const p = paintTile(t, color);
      expect(contrast(p.ink, lower(p))).toBeGreaterThanOrEqual(4.5);
      expect(contrast(solid(p.sub), lower(p))).toBeGreaterThanOrEqual(4.5);
      if (p.iconOpacity === 1) expect(contrast(p.icon, p.to)).toBeGreaterThanOrEqual(3);
    }
  });

  it.each(THEME_ORDER)('%s: the hero tile is readable in every game space', (id) => {
    for (const accent of [null, ...Object.values(GAME_ACCENTS)]) {
      const t = tintedTheme(THEMES[id], accent);
      const p = paintTile(t, t.colors.primary, t.look.second);
      expect(contrast(p.ink, lower(p))).toBeGreaterThanOrEqual(4.5);
      expect(contrast(solid(p.sub), lower(p))).toBeGreaterThanOrEqual(4.5);
      expect(contrast(p.action.ink, p.action.bg)).toBeGreaterThanOrEqual(4.4);
    }
  });

  it('soft themes are flat pastels, bold ones fade down', () => {
    const soft = paintTile(THEMES.sakura, MODE_COLORS.scrims);
    expect(soft.from).toBe(soft.to);
    const bold = paintTile(THEMES.arena, MODE_COLORS.scrims);
    expect(bold.from).not.toBe(bold.to);
  });
});
