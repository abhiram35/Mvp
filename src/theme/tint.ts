// Game colours (Game Spaces): the active theme keeps its surfaces, fonts and shapes, and takes the
// selected game's colour as its main action colour. Every screen reads useTheme(), so buttons,
// tab highlights, links and rings all follow the game you're in.
import { contrast, ensureContrast, mixHex, readablePartner } from './design';
import type { AppTheme } from './themes';

const INK = ['#FFFFFF', '#0D0D0D'] as const;

/** `base` with `accent` as its primary, kept readable on its background (≥ 3:1, UI contrast). */
export function tintTheme(base: AppTheme, accent: string): AppTheme {
  const primary = ensureContrast(accent, [base.colors.bg, base.colors.surface], 3);
  const onPrimary = contrast(INK[0], primary) >= contrast(INK[1], primary) ? INK[0] : INK[1];
  return {
    ...base,
    // The first light and the gradient follow the game too. A theme whose fill is flat stays flat.
    look: {
      ...base.look,
      second: base.look.second === base.colors.primary ? primary : readablePartner(primary, base.look.second, onPrimary),
      glow: [accent, base.look.glow[1]],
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
