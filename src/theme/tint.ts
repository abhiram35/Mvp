// Game colours (Game Spaces): the active theme keeps its surfaces, fonts and shapes, and takes the
// selected game's colour as its main action colour. Every screen reads useTheme(), so buttons,
// tab highlights, links and rings all follow the game you're in.
import { contrast, ensureContrast, mixHex, readablePartner } from './design';
import type { AppTheme } from './themes';

const WHITE = '#FFFFFF';
const DARK = '#0D0D0D';

/**
 * The fill and its label for any colour (a game's, usually), kept visible on the background (≥ 3:1).
 *
 * The label stays the theme's own (white on Arena and Sakura, dark on Strike) wherever the colour
 * can carry it: a red or violet that is nearly dark enough for white is deepened a little until
 * white reads at 4.5:1. Bright colours (yellow, lime, orange) take a dark label on every theme.
 */
export function fillAndLabel(base: AppTheme, accent: string): { primary: string; onPrimary: string } {
  const fill = ensureContrast(accent, [base.colors.bg, base.colors.surface], 3);
  const whiteLabels = contrast(base.colors.onPrimary, '#000000') > contrast(base.colors.onPrimary, WHITE);
  if (whiteLabels && contrast(WHITE, accent) >= 3) return { primary: ensureContrast(fill, [WHITE], 4.5), onPrimary: WHITE };
  if (contrast(DARK, fill) >= 4.5) return { primary: fill, onPrimary: DARK };
  return { primary: ensureContrast(fill, [WHITE], 4.5), onPrimary: WHITE };
}

/** `base` with `accent` as its primary. */
export function tintTheme(base: AppTheme, accent: string): AppTheme {
  const { primary, onPrimary } = fillAndLabel(base, accent);
  return {
    ...base,
    // The first light and the gradient follow the game too. A theme whose fill is flat stays flat.
    look: {
      ...base.look,
      second: base.look.second === base.colors.primary ? primary : readablePartner(primary, base.look.second, onPrimary),
      // On a light theme the light is a pastel: the full colour would look like a stain.
      glow: [base.dark ? accent : mixHex(accent, WHITE, 0.5), base.look.glow[1]],
    },
    colors: {
      ...base.colors,
      primary,
      primaryPressed: mixHex(primary, '#000000', 0.18),
      onPrimary,
    },
  };
}

// One tinted object per (theme object, accent), so makeStyles' per-theme cache keeps working.
const cache = new WeakMap<AppTheme, Map<string, AppTheme>>();

export function tintedTheme(base: AppTheme, accent: string | null): AppTheme {
  if (!accent) return base;
  let byAccent = cache.get(base);
  if (!byAccent) {
    byAccent = new Map();
    cache.set(base, byAccent);
  }
  let t = byAccent.get(accent);
  if (!t) {
    t = tintTheme(base, accent);
    byAccent.set(accent, t);
  }
  return t;
}
